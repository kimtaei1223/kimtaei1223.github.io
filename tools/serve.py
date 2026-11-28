#!/usr/bin/env python3
"""CV 사이트를 내 컴퓨터에서 열고, 편집 화면의 "저장"을 받아 이 폴더에 바로 쓴다.

실행:  python3 tools/serve.py        (맥에서는 "CV 편집 열기.command" 를 더블클릭)
옵션:  --port 8765   --root <사이트 폴더>   --no-open

- 이 컴퓨터(127.0.0.1)에서만 접속된다. 다른 기기에서는 열리지 않는다.
- 쓸 수 있는 곳은 data/cv.json, assets/photos/, assets/logos/ 뿐이다.
- cv.json 을 덮어쓰기 전에 이전 내용을 tools/backups/ 에 남긴다 (실수로 지웠을 때 되찾는 용도).
- 파이썬 기본 기능만 쓴다. 따로 설치할 것이 없다.
"""
import argparse
import json
import os
import re
import sys
import tempfile
import threading
import time
import urllib.request
import webbrowser
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_BYTES = 25 * 1024 * 1024  # 파일 하나의 최대 크기

# 편집 화면이 쓸 수 있는 경로. 이름은 영문 소문자·숫자·하이픈만 (편집 화면이 그렇게 만든다).
WRITABLE = re.compile(
    r"data/cv\.json|assets/(?:photos|logos)/[a-z0-9][a-z0-9-]{0,120}\.(?:jpg|jpeg|png|svg)"
)


BACKUP_EVERY = 30 * 60  # 초. 이 시간 안에 이미 남겼으면 또 남기지 않는다 (편집할 때마다 한 벌꼴)
BACKUP_KEEP = 40        # 남겨 두는 개수


def backup_cv(root: Path, target: Path, new_data: bytes) -> None:
    """cv.json 을 덮어쓰기 전에 이전 내용을 tools/backups/ 에 남긴다."""
    try:
        if not target.is_file():
            return
        old = target.read_bytes()
        if old == new_data:
            return
        folder = root / "tools" / "backups"
        folder.mkdir(parents=True, exist_ok=True)
        existing = sorted(folder.glob("cv-*.json"))
        if existing and time.time() - existing[-1].stat().st_mtime < BACKUP_EVERY:
            return
        (folder / time.strftime("cv-%Y%m%d-%H%M%S.json")).write_bytes(old)
        for stale in sorted(folder.glob("cv-*.json"))[:-BACKUP_KEEP]:
            stale.unlink()
    except OSError:
        pass  # 백업을 못 남겨도 저장은 계속한다


def looks_right(rel: str, data: bytes) -> bool:
    """확장자와 실제 내용이 맞는지 본다."""
    if rel == "data/cv.json":
        try:
            doc = json.loads(data.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return False
        return (
            isinstance(doc, dict)
            and isinstance(doc.get("profile"), dict)
            and isinstance(doc.get("sections"), list)
        )
    if rel.endswith((".jpg", ".jpeg")):
        return data.startswith(b"\xff\xd8\xff")
    if rel.endswith(".png"):
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if rel.endswith(".svg"):
        try:
            return "<svg" in data.decode("utf-8").lower()
        except UnicodeDecodeError:
            return False
    return False


class Handler(SimpleHTTPRequestHandler):
    server_version = "CVSite"

    def log_message(self, fmt, *args):  # 요청마다 줄을 찍지 않는다
        pass

    def end_headers(self):
        # 고친 내용이 바로 보이도록 브라우저가 예전 파일을 붙들고 있지 않게 한다.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def list_directory(self, path):  # 폴더 목록은 보여 주지 않는다
        self.send_error(HTTPStatus.NOT_FOUND)
        return None

    # ---- 편집 요청이 이 컴퓨터의 편집 화면에서 온 것인지 확인 ----

    def _trusted(self) -> bool:
        port = self.server.server_address[1]
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        # 다른 이름으로 이 서버에 닿게 만드는 수법(DNS rebinding)을 막는다.
        if self.headers.get("Host", "") not in hosts:
            return False
        # 다른 웹사이트가 보낸 요청을 막는다.
        origin = self.headers.get("Origin")
        if origin is not None and origin not in {"http://" + h for h in hosts}:
            return False
        # 이 머리말은 다른 사이트의 스크립트가 허락 없이 붙일 수 없다.
        return self.headers.get("X-CV-Edit") == "1"

    def _reply(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _is(self, name: str) -> bool:
        return self.path.split("?", 1)[0].rstrip("/").endswith("/__edit/" + name)

    def do_GET(self):
        # 편집 화면이 "여기서 바로 저장할 수 있나?"를 물어보는 주소
        if self._is("ping"):
            if not self._trusted():
                return self._reply(HTTPStatus.FORBIDDEN, {"ok": False})
            return self._reply(HTTPStatus.OK, {"ok": True})
        return super().do_GET()

    def do_PUT(self):
        if not self._is("file"):
            return self.send_error(HTTPStatus.NOT_FOUND)
        if not self._trusted():
            return self._reply(HTTPStatus.FORBIDDEN, {"ok": False, "error": "forbidden"})

        rel = self.headers.get("X-CV-Path", "")
        if not WRITABLE.fullmatch(rel):
            return self._reply(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "path"})

        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self._reply(HTTPStatus.LENGTH_REQUIRED, {"ok": False, "error": "length"})
        if not 0 < length <= MAX_BYTES:
            return self._reply(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"ok": False, "error": "size"})

        data = self.rfile.read(length)
        if len(data) != length or not looks_right(rel, data):
            return self._reply(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "content"})

        root = Path(self.directory).resolve()
        target = (root / rel).resolve()
        if root not in target.parents:  # 바로가기(심볼릭 링크)로 폴더 밖을 가리키는 경우
            return self._reply(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "path"})

        # 임시 파일에 다 쓴 뒤 이름을 바꾼다. 쓰다가 끊겨도 원래 파일이 깨지지 않는다.
        if rel == "data/cv.json":
            backup_cv(root, target, data)

        tmp = None
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=target.parent, prefix=".saving-")
            with os.fdopen(fd, "wb") as f:
                f.write(data)
            os.chmod(tmp, 0o644)
            os.replace(tmp, target)
        except OSError:
            if tmp and os.path.exists(tmp):
                os.unlink(tmp)
            return self._reply(HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "error": "write"})
        return self._reply(HTTPStatus.OK, {"ok": True})


def already_running(port: int) -> bool:
    """그 포트에 이미 이 편집 서버가 떠 있는지."""
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/__edit/ping", headers={"X-CV-Edit": "1"}
    )
    try:
        with urllib.request.urlopen(req, timeout=1.5) as res:
            return json.loads(res.read().decode("utf-8")).get("ok") is True
    except Exception:
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="CV 사이트 편집용 서버")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--root", default=str(Path(__file__).resolve().parent.parent))
    parser.add_argument("--no-open", action="store_true", help="브라우저를 자동으로 열지 않는다")
    args = parser.parse_args()

    root = Path(args.root).resolve()
    if not (root / "data" / "cv.json").is_file():
        print(f"이 폴더에는 CV 사이트가 없습니다 (data/cv.json 이 없음): {root}")
        return 1

    def open_browser(port: int) -> None:
        if not args.no_open:
            webbrowser.open(f"http://127.0.0.1:{port}/?edit")

    # 주소가 바뀌면 브라우저에 보관해 둔 편집 내용을 못 찾으므로, 되도록 같은 포트를 쓴다.
    server = None
    for port in range(args.port, args.port + 10):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(root)))
            break
        except OSError:
            if already_running(port):
                print(f"이미 열려 있습니다: http://127.0.0.1:{port}/?edit")
                open_browser(port)
                return 0
    if server is None:
        print("쓸 수 있는 포트를 찾지 못했습니다.")
        return 1

    port = server.server_address[1]
    print("CV 편집 화면을 엽니다.")
    print(f"  보기:  http://127.0.0.1:{port}/")
    print(f"  편집:  http://127.0.0.1:{port}/?edit")
    print("이 창을 닫으면 꺼집니다. (끄기: Ctrl+C)")
    sys.stdout.flush()
    threading.Timer(0.4, open_browser, [port]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
