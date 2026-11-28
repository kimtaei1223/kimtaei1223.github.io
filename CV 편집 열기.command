#!/bin/bash
# 더블클릭하면 브라우저에 CV 편집 화면(인터넷에 올린 사이트)이 열립니다.
# 그 전에 이 폴더를 인터넷에 있는 최신 내용으로 맞춰 둡니다. (내 컴퓨터의 사본 = 백업)

SITE="https://kimtaei1223.github.io/"

cd "$(dirname "$0")" || exit 1
if git pull --ff-only --quiet 2>/dev/null; then
  echo "이 폴더를 인터넷에 있는 최신 내용으로 맞췄습니다."
else
  echo "이 폴더를 최신 내용으로 맞추지 못했습니다. (편집에는 지장이 없습니다.)"
fi

open "${SITE}?edit"
echo "브라우저에 편집 화면을 열었습니다. 이 창은 닫아도 됩니다."
