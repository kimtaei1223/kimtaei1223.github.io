/* 편집 모드: 주소 끝에 ?edit 를 붙였을 때만 불러온다.
   바꾼 내용과 고른 사진·로고는 이 브라우저에 임시로 보관되고,
   아래 막대의 "저장"을 누르면 사이트 폴더(data/cv.json, assets/…)에 쓴다.
   저장하는 길은 세 가지이고, 위에서부터 되는 것을 쓴다.
   1. 인터넷에 올린 사이트(index.html 에 cv-repo 가 적혀 있음): 열쇠로 로그인해서 GitHub 저장소에 직접 저장한다.
   2. 내 컴퓨터의 편집용 서버(tools/serve.py): 그 서버가 폴더에 바로 쓴다.
   3. 그 밖: 폴더를 한 번 골라서 쓰거나(Chrome·Edge), cv.json 하나로 내려받는다. */
(() => {
  'use strict';

  const CV = window.CV;
  const { h } = CV;
  const DRAFT_KEY = 'cv-draft-v1';
  const FIXED_IDS = ['hero', 'sections', 'foot', 'nav-links', 'nav-mark'];
  const str = (value) => JSON.stringify(value);

  let state;          // 지금 편집 중인 내용
  let baseFp = '';    // 편집을 시작할 때 사이트 내용의 지문
  let undo = [];      // 되돌리기용 이전 상태들
  let preview = false;
  let note = '';      // 방금 한 일
  let bar;
  let siteDir = null; // 저장할 사이트 폴더 (처음 저장할 때 한 번 고른다)
  let savedStr = '';  // 마지막으로 폴더에 저장한 내용
  let origin = null;  // 편집 화면을 열었을 때의 내용 ("처음으로"가 돌아갈 곳)

  /* ---------- 입력 칸 정의 ---------- */

  const F = (key, label, type = 'text', more = {}) => ({ key, label, type, ...more });

  const LAYOUTS = [
    ['timeline', '기간 · 제목 · 설명 (학력, 경력, 활동)'],
    ['list', '날짜 · 제목 (수상, 장학금)'],
    ['publications', '논문'],
    ['grid', '분류 · 내용, 2열 (기술)'],
    ['pairs', '이름 · 내용 (언어)'],
  ];
  const DATED = ['timeline', 'list', 'publications']; // 새 항목이 맨 위에 붙는 모양

  const ITEM_FIELDS = {
    timeline: [
      F('date', '기간', 'text', { ph: 'Mar. 2026 – Present' }),
      F('title', '제목'),
      F('award', '수상 (트로피 표시)', 'text', { ph: 'Excellence Award · 1,000,000 KRW' }),
      F('subtitle', '소속 · 학과'),
      F('role', '역할 · 학위'),
      F('description', '설명', 'textarea'),
      F('note', '비고', 'text', { ph: 'GPA: 4.12 / 4.5' }),
      F('tags', '태그 (쉼표로 구분)', 'tags'),
      F('location', '지역', 'text', { ph: 'Daegu, Korea' }),
    ],
    publications: [
      F('title', '논문 제목', 'textarea', { rows: 2 }),
      F('authors', '저자 (쉼표로 구분)', 'tags'),
      F('status', '상태', 'text', { ph: 'To be presented' }),
      F('venue', '학회 · 저널, 날짜'),
      F('link', '논문 링크', 'text', { ph: 'https://' }),
      F('tags', '태그 (쉼표로 구분)', 'tags'),
    ],
    list: [
      F('date', '날짜', 'text', { ph: 'Jul. 2025' }),
      F('title', '제목'),
      F('detail', '세부 내용'),
    ],
    grid: [F('label', '분류'), F('value', '내용', 'textarea', { rows: 2 })],
    pairs: [F('label', '이름'), F('value', '내용')],
  };

  const SECTION_FIELDS = [
    F('title', '섹션 제목', 'text', { required: true }),
    F('nav', '메뉴에 보일 이름 (비우면 제목 그대로)'),
  ];
  const LAYOUT_FIELD = F('layout', '항목 모양', 'select', { options: LAYOUTS });
  const LOGOS_FIELD = F('logos', '항목마다 로고 넣기', 'check'); // 기간·제목·설명 모양에서만 쓴다

  const PROFILE_FIELDS = [
    F('label', '이름 위 작은 글씨'),
    F('name', '이름', 'text', { required: true }),
    F('lines', '이름 아래 줄 (한 줄에 하나씩)', 'lines', { rows: 2 }),
    F('bio', '자기소개', 'textarea', { rows: 5 }),
    F('interests', '관심 분야 (쉼표로 구분)', 'tags'),
    F('imageAlt', '배경 사진 설명'),
  ];

  const CONTACT_FIELDS = [
    F('type', '종류', 'select', {
      options: [
        ['email', '이메일'], ['location', '주소'], ['linkedin', 'LinkedIn'],
        ['github', 'GitHub'], ['phone', '전화'], ['link', '웹 링크'],
      ],
    }),
    F('text', '보일 글자', 'textarea', { rows: 2 }),
    F('href', '링크 주소 (이메일 · 전화 · 주소는 비워도 됨)', 'text', { ph: 'https://' }),
  ];

  const META_FIELDS = [
    F('title', '브라우저 탭 제목'),
    F('initials', '왼쪽 위 글자', 'text', { ph: 'TK' }),
    F('footer', '맨 아래 왼쪽 글자'),
  ];

  /* ---------- 경로 도구 ("sections.2.items.0" 같은 주소) ---------- */

  const getAt = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), state);

  const split = (path) => {
    const parts = path.split('.');
    const key = parts.pop();
    return [parts.join('.'), Number(key)];
  };

  const sectionOf = (path) => {
    const m = path.match(/^sections\.(\d+)/);
    return m ? state.sections[m[1]] : null;
  };

  const kindOf = (path) => {
    if (path === 'profile') return 'profile';
    if (path === 'meta') return 'meta';
    if (path.startsWith('profile.contact')) return 'contact';
    if (/^sections\.\d+\.items/.test(path)) return 'item';
    return 'section';
  };

  const fieldsFor = (path, adding) => {
    switch (kindOf(path)) {
      case 'profile': return PROFILE_FIELDS;
      case 'meta': return META_FIELDS;
      case 'contact': return CONTACT_FIELDS;
      case 'item': return ITEM_FIELDS[sectionOf(path).layout] || ITEM_FIELDS.list;
      default:
        if (adding) return [...SECTION_FIELDS, LAYOUT_FIELD];
        return sectionOf(path).layout === 'timeline' ? [...SECTION_FIELDS, LOGOS_FIELD] : SECTION_FIELDS;
    }
  };

  const KIND_NAME = { profile: '프로필', meta: '사이트 정보', contact: '연락처', item: '항목', section: '섹션' };

  const nameOf = (value) => {
    const s = value && (value.title || value.label || value.text || value.name);
    return s ? String(s).split('\n')[0].slice(0, 30) : '항목';
  };

  // 새 항목이 맨 위에 붙는 목록인지 (날짜가 있는 모양은 최신이 위)
  const addsOnTop = (listPath) =>
    kindOf(listPath) === 'item' && DATED.includes(sectionOf(listPath).layout);

  const uniqueId = (label) => {
    const base = String(label || '').toLowerCase().normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section';
    const taken = new Set([...FIXED_IDS, ...state.sections.map((s) => s.id)]);
    let id = base;
    for (let n = 2; taken.has(id); n++) id = base + '-' + n;
    return id;
  };

  /* ---------- 임시 저장 ---------- */

  const fingerprint = (s) => {
    let x = 5381;
    for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0;
    return s.length + ':' + x;
  };

  const dirty = () => str(state) !== str(CV.published);

  const readDraft = () => {
    try { return JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch { return null; }
  };

  const saveDraft = () => {
    try {
      if (dirty()) localStorage.setItem(DRAFT_KEY, str({ base: baseFp, data: state }));
      else localStorage.removeItem(DRAFT_KEY);
    } catch { /* 저장소를 못 쓰는 브라우저에서는 창을 닫기 전까지만 유지된다 */ }
  };

  /* ---------- 바꾸기 ---------- */

  const change = (message, fn) => {
    undo.push(str(state));
    if (undo.length > 100) undo.shift();
    fn();
    note = message;
    commit();
  };

  // 내용이 바뀐 뒤 공통으로 하는 일: 브라우저에 보관 → 다시 그리기 → (가능하면) 바로 저장
  const commit = () => {
    saveDraft();
    paint();
    autoSave();
  };

  const isEmpty = (v) => v === '' || v == null || v === false || (Array.isArray(v) && !v.length);

  const add = (listPath) => {
    const kind = kindOf(listPath);
    const title = kind === 'item' ? `${sectionOf(listPath).title || ''} 항목 추가`.trim() : KIND_NAME[kind] + ' 추가';
    openForm(title, fieldsFor(listPath, true), null, (values) => {
      const item = {};
      for (const [k, v] of Object.entries(values)) if (!isEmpty(v)) item[k] = v;
      const filled = Object.keys(item).filter((k) => k !== 'type' && k !== 'layout');
      if (!filled.length) return;
      change(`'${nameOf(item)}' 추가`, () => {
        if (kind === 'section') { item.id = uniqueId(item.nav || item.title); item.items = []; }
        const list = getAt(listPath);
        if (addsOnTop(listPath)) list.unshift(item); else list.push(item);
      });
      if (kind === 'section') document.getElementById(item.id)?.scrollIntoView({ block: 'center' });
    });
  };

  const edit = (path) => {
    const kind = kindOf(path);
    openForm(KIND_NAME[kind] + ' 수정', fieldsFor(path, false), getAt(path), (values) => {
      const what = kind === 'profile' || kind === 'meta'
        ? `${KIND_NAME[kind]} 수정`
        : `'${nameOf({ ...getAt(path), ...values })}' 수정`;
      change(what, () => {
        const target = getAt(path);
        for (const [k, v] of Object.entries(values)) {
          if (isEmpty(v)) delete target[k]; else target[k] = v;
        }
      });
    });
  };

  const remove = (path) => {
    const [listPath, i] = split(path);
    const list = getAt(listPath);
    change(`'${nameOf(list[i])}' 삭제`, () => list.splice(i, 1));
  };

  const move = (path, step) => {
    const [listPath, i] = split(path);
    const list = getAt(listPath);
    const j = i + step;
    if (j < 0 || j >= list.length) return;
    change(`'${nameOf(list[i])}' ${step < 0 ? '위로' : '아래로'}`, () => {
      [list[i], list[j]] = [list[j], list[i]];
    });
  };

  const undoLast = () => {
    if (!undo.length) return;
    state = CV.normalize(JSON.parse(undo.pop()));
    note = '되돌림';
    commit();
  };

  const core = (data) => str({ ...data, meta: { ...data.meta, updated: '' } });
  const atOrigin = () => core(state) === core(origin);

  const reset = () => {
    if (atOrigin()) return;
    change('편집 화면을 열었을 때의 내용으로 되돌림', () => { state = CV.clone(origin); });
  };

  /* ---------- 고른 그림 파일 보관 (저장을 누르기 전까지) ---------- */

  // 고른 사진·로고는 "저장"을 누를 때 사이트 폴더에 쓴다. 그 전까지는 브라우저에 보관하고,
  // 새로고침해도 남도록 IndexedDB 에도 넣어 둔다.
  const pending = new Map(); // 'assets/logos/x.png' → Blob

  const idb = (() => {
    let opened;
    const open = () => opened || (opened = new Promise((resolve, reject) => {
      const req = indexedDB.open('cv-editor', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
    const run = async (mode, fn) => {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('kv', mode);
        const req = fn(tx.objectStore('kv'));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    };
    // 저장소를 못 쓰는 브라우저에서는 조용히 넘어간다 (창을 닫기 전까지만 유지된다).
    const quiet = (promise) => promise.catch(() => undefined);
    return {
      get: (key) => quiet(run('readonly', (s) => s.get(key))),
      set: (key, value) => quiet(run('readwrite', (s) => s.put(value, key))),
      del: (key) => quiet(run('readwrite', (s) => s.delete(key))),
      keys: () => quiet(run('readonly', (s) => s.getAllKeys())),
    };
  })();

  const holdFile = async (src, blob) => {
    pending.set(src, blob);
    if (CV.srcMap[src]) URL.revokeObjectURL(CV.srcMap[src]);
    CV.srcMap[src] = URL.createObjectURL(blob); // 저장 전에도 화면에 보이도록
    await idb.set('file:' + src, blob);
  };

  const loadPending = async () => {
    for (const key of (await idb.keys()) || []) {
      if (typeof key !== 'string' || !key.startsWith('file:')) continue;
      const blob = await idb.get(key);
      if (!(blob instanceof Blob)) continue;
      const src = key.slice(5);
      pending.set(src, blob);
      CV.srcMap[src] = URL.createObjectURL(blob);
    }
  };

  const clearPending = async () => {
    for (const src of pending.keys()) await idb.del('file:' + src);
    pending.clear(); // 화면용 임시 주소(CV.srcMap)는 이 창을 닫을 때까지 그대로 둔다
  };

  // 보관분 가운데 더는 필요 없는 것을 지운다: 안 쓰는 것, 그리고 사이트에 이미 올라가 있는 것.
  // (GitHub 에 저장한 직후 1분쯤은 공개 사이트에 아직 없을 수 있다. 그동안은 남겨 두어 편집 화면에 보이게 한다.)
  const prunePending = async () => {
    const used = usedSources();
    for (const src of [...pending.keys()]) {
      let drop = !used.has(src);
      if (!drop) {
        try { drop = (await fetch(src, { method: 'HEAD', cache: 'no-store' })).ok; } catch { drop = false; }
      }
      if (drop) { pending.delete(src); await idb.del('file:' + src); }
    }
  };

  // 지금 내용이 실제로 쓰고 있는 그림 경로들
  const eachImage = (fn) => {
    if (state.profile.image) state.profile.image = fn(state.profile.image);
    for (const section of state.sections) {
      for (const item of section.items) {
        if (item.logo) item.logo = fn(item.logo);
        for (const im of Array.isArray(item.images) ? item.images : []) {
          if (im && im.src) im.src = fn(im.src);
        }
      }
    }
  };
  const usedSources = () => {
    const used = new Set();
    eachImage((src) => { used.add(src); return src; });
    return used;
  };

  /* ---------- 저장 ---------- */

  const monthStamp = () => {
    const d = new Date();
    const months = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'Jun.', 'Jul.', 'Aug.', 'Sep.', 'Oct.', 'Nov.', 'Dec.'];
    return months[d.getMonth()] + ' ' + d.getFullYear();
  };

  const download = (text) => {
    const a = h('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = 'cv.json';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  // "CV 편집 열기"로 연 경우: 편집용 서버가 저장을 바로 받아 준다.
  let direct = false;
  const EDIT_HEADERS = { 'X-CV-Edit': '1' };

  const probeDirect = async () => {
    try {
      const res = await fetch('__edit/ping', { headers: EDIT_HEADERS, cache: 'no-store' });
      direct = res.ok && (await res.json()).ok === true;
    } catch { direct = false; }
  };

  const putDirect = async (path, body) => {
    const res = await fetch('__edit/file', {
      method: 'PUT',
      headers: { ...EDIT_HEADERS, 'X-CV-Path': path },
      body,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
  };

  /* ---------- GitHub 에 바로 저장 (인터넷에 올린 사이트에서 편집할 때) ---------- */

  // index.html 에 <meta name="cv-repo" content="주인/저장소"> 가 있으면, 편집 화면은 그 저장소에 직접 저장한다.
  // 로그인은 그 저장소만 고칠 수 있는 열쇠(fine-grained personal access token)로 한다.
  const metaOf = (name) => {
    const m = document.querySelector(`meta[name="${name}"]`);
    return m ? m.content.trim() : '';
  };
  const GH = {
    repo: metaOf('cv-repo'),                 // 예: kimtaei1223/kimtaei1223.github.io
    branch: metaOf('cv-branch') || 'main',
    site: metaOf('cv-site'),                 // 공개 주소
    api: metaOf('cv-api') || 'https://api.github.com', // (시험할 때만 다른 주소를 쓴다)
    token: '',
    head: '',                                // 편집 화면이 알고 있는 최신 커밋
    author: null,
  };
  const KEY_NAME = 'cv-github-key';
  let github = false; // GitHub 에 저장하는 방식으로 편집 중인지

  const gh = async (path, options = {}) => {
    const res = await fetch(GH.api + path, {
      ...options,
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + GH.token,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      const error = new Error('GitHub ' + res.status);
      error.status = res.status;
      throw error;
    }
    return res;
  };
  const ghJson = async (path, options) => (await gh(path, options)).json();
  const ghSend = (path, body, method = 'POST') =>
    ghJson(path, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

  // 열쇠가 이 저장소를 고칠 수 있는지 확인한다.
  // 결과: 'ok' | 'bad'(틀렸거나 만료·폐기됨) | 'readonly'(이 저장소를 고칠 권한이 없음) | 'offline'
  const checkKey = async (key) => {
    GH.token = key;
    try {
      const user = await ghJson('/user');
      // 고칠 권한은 실제로 써 봐야 안다. 어디에도 연결되지 않는 빈 조각을 하나 만들어 본다(사이트는 바뀌지 않는다).
      await ghSend(`/repos/${GH.repo}/git/blobs`, { content: '', encoding: 'utf-8' });
      // 저장 기록에 개인 이메일이 남지 않도록 GitHub 의 가림 주소를 쓴다.
      GH.author = { name: user.login, email: `${user.id}+${user.login}@users.noreply.github.com` };
      return 'ok';
    } catch (error) {
      if (error.status === 401) return 'bad';
      if (error.status === 403 || error.status === 404) return 'readonly';
      return 'offline';
    }
  };

  // 저장소의 가장 최근 내용. (공개 사이트는 저장하고 1분쯤 뒤에야 바뀌므로, 편집 화면은 저장소에서 직접 읽는다.)
  const ghLoad = async () => {
    const ref = await ghJson(`/repos/${GH.repo}/git/ref/heads/${GH.branch}`);
    GH.head = ref.object.sha;
    const res = await gh(`/repos/${GH.repo}/contents/data/cv.json?ref=${GH.head}`, {
      headers: { Accept: 'application/vnd.github.raw+json' },
    });
    return CV.normalize(JSON.parse(await res.text()));
  };

  // 파일들을 한 번의 저장 기록(커밋)으로 올린다. files: [[경로, 글자 또는 Blob], …]
  const ghCommit = async (files) => {
    const base = `/repos/${GH.repo}/git`;
    const ref = await ghJson(`${base}/ref/heads/${GH.branch}`);
    if (ref.object.sha !== GH.head) {
      // 다른 기기에서 먼저 고쳤다. 덮어쓰지 않고 멈춘다.
      const error = new Error('moved');
      error.moved = true;
      throw error;
    }
    const parent = await ghJson(`${base}/commits/${GH.head}`);
    const tree = [];
    for (const [path, body] of files) {
      if (typeof body === 'string') {
        tree.push({ path, mode: '100644', type: 'blob', content: body });
      } else {
        const data = (await toDataUrl(body)).split(',')[1];
        const blob = await ghSend(`${base}/blobs`, { content: data, encoding: 'base64' });
        tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
      }
    }
    const made = await ghSend(`${base}/trees`, { base_tree: parent.tree.sha, tree });
    const commit = await ghSend(`${base}/commits`, {
      message: 'CV 수정', tree: made.sha, parents: [GH.head], author: GH.author, committer: GH.author,
    });
    await ghSend(`${base}/refs/heads/${GH.branch}`, { sha: commit.sha }, 'PATCH');
    GH.head = commit.sha;
  };

  const readKey = () => { try { return localStorage.getItem(KEY_NAME) || ''; } catch { return ''; } };
  const forgetKey = () => { try { localStorage.removeItem(KEY_NAME); } catch { /* 없음 */ } };

  // 열쇠를 물어보는 창. 맞는 열쇠를 넣으면 true, 취소하면 false.
  const askKey = (firstMessage) => new Promise((resolve) => {
    const repoName = GH.repo.split('/')[1] || GH.repo;
    const makeUrl = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({
      name: 'CV edit', description: 'Key for the CV site edit screen', expires_in: '366', contents: 'write',
    });

    const dlg = h('dialog', 'ed-dialog');
    const make = h('a', 'ed-btn primary', 'GitHub 에서 열쇠 만들기');
    make.href = makeUrl;
    make.target = '_blank';
    make.rel = 'noopener noreferrer';

    const input = h('input');
    input.type = 'password';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = 'github_pat_…';
    input.setAttribute('aria-label', '열쇠 붙여 넣기');

    const msg = h('p', 'ed-hint bad', firstMessage || '');
    const cancel = button('취소');
    const ok = button('확인', 'primary');
    ok.type = 'submit';

    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      if (dlg.open) dlg.close();
      dlg.remove();
      resolve(value);
    };

    const form = h('form', '',
      h('h3', '', '편집하려면 열쇠가 필요합니다'),
      h('div', 'ed-fields',
        h('ol', 'ed-steps',
          h('li', '', make),
          h('li', '', '열린 화면의 Repository access 에서 ', h('b', '', 'Only select repositories'), ' 를 고르고 ', h('b', '', repoName), ' 를 선택합니다.'),
          h('li', '', '맨 아래 ', h('b', '', 'Generate token'), ' 을 누르고, 나온 글자(github_pat_…)를 복사합니다.'),
          h('li', '', '아래 칸에 붙여 넣고 확인을 누릅니다.')),
        input,
        msg,
        h('p', 'ed-hint', '열쇠는 이 브라우저에만 저장됩니다. 내 기기에서만 쓰세요. 한 번 넣으면 다음부터는 묻지 않습니다.')),
      h('div', 'ed-actions', cancel, ok));

    cancel.addEventListener('click', () => finish(false));
    dlg.addEventListener('close', () => finish(false));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const key = input.value.trim();
      if (!key) return;
      ok.disabled = true;
      msg.textContent = '확인하는 중…';
      const result = await checkKey(key);
      ok.disabled = false;
      if (result === 'ok') {
        try { localStorage.setItem(KEY_NAME, key); } catch { /* 저장 못 하면 이번에만 쓴다 */ }
        finish(true);
        return;
      }
      msg.textContent = {
        bad: '열쇠가 맞지 않습니다. 복사한 글자 전체를 붙여 넣었는지 확인하세요.',
        readonly: `이 열쇠로는 이 사이트를 고칠 수 없습니다. 2번에서 ${repoName} 를 골랐는지 확인하고 열쇠를 다시 만드세요.`,
        offline: 'GitHub 에 연결하지 못했습니다. 인터넷 연결을 확인하세요.',
      }[result];
    });

    dlg.append(form);
    document.body.append(dlg);
    dlg.showModal();
    input.focus();
  });

  // 저장해 둔 열쇠가 있으면 그대로 쓰고, 없거나 못 쓰게 됐으면 물어본다.
  const login = async () => {
    const key = readKey();
    let message = '';
    if (key) {
      const result = await checkKey(key);
      if (result === 'ok') return true;
      if (result === 'offline') {
        await ask('GitHub 에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.', [['ok', '닫기']]);
        return false;
      }
      forgetKey();
      message = result === 'bad'
        ? '저장해 둔 열쇠가 만료되었거나 폐기되었습니다. 새로 만들어 넣어 주세요.'
        : '저장해 둔 열쇠로는 이 사이트를 고칠 수 없습니다. 새로 만들어 넣어 주세요.';
    }
    return askKey(message);
  };

  const logout = () => {
    forgetKey();
    exit();
  };

  const canPickFolder = typeof window.showDirectoryPicker === 'function';

  const isSiteFolder = async (dir) => {
    try {
      await (await dir.getDirectoryHandle('data')).getFileHandle('cv.json');
      return true;
    } catch { return false; }
  };

  // 저장할 사이트 폴더를 정한다. 처음 한 번만 고르면 다음부터는 기억한다.
  // 결과: 'ok' | 'cancel' | 'wrong'(다른 폴더를 고름) | 'fail'(폴더에 쓸 수 없음)
  const ensureFolder = async () => {
    if (siteDir) return 'ok';
    try {
      const saved = await idb.get('dir');
      if (saved
          && (await saved.requestPermission({ mode: 'readwrite' })) === 'granted'
          && (await isSiteFolder(saved))) {
        siteDir = saved;
        return 'ok';
      }
    } catch { /* 아래에서 새로 고른다 */ }

    const answer = await ask(
      '저장할 곳을 한 번만 정하면 됩니다. 다음 창에서, 이 사이트의 파일(index.html · data · assets)이 들어 있는 폴더를 고르세요.',
      [['pick', '사이트 폴더 고르기'], ['cancel', '취소']], 'cancel');
    if (answer !== 'pick') return 'cancel';
    try {
      const dir = await window.showDirectoryPicker({ id: 'cv-site', mode: 'readwrite' });
      if (!(await isSiteFolder(dir))) return 'wrong';
      siteDir = dir;
      await idb.set('dir', dir);
      return 'ok';
    } catch (error) {
      return error && error.name === 'AbortError' ? 'cancel' : 'fail';
    }
  };

  // parts 예: ['assets', 'photos', 'a.jpg']. 없는 폴더는 만든다.
  const writeFile = async (parts, content) => {
    let dir = siteDir;
    for (const name of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(name, { create: true });
    const out = await (await dir.getFileHandle(parts[parts.length - 1], { create: true })).createWritable();
    await out.write(content);
    await out.close();
  };

  const toDataUrl = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

  // ---- 바꿀 때마다 바로 저장 ----
  // 묻지 않고 쓸 수 있는 길(편집용 서버, 또는 이미 고른 사이트 폴더)이 있으면
  // 내용을 바꿀 때마다 곧바로 사이트 폴더에 쓴다. 따로 "저장"을 누를 필요가 없다.

  let saving = false;         // 저장이 진행 중인지
  let saveAgain = false;      // 저장하는 사이에 또 바뀌었는지
  let saveMark = '';          // '' | 'saving' | 'failed' | 'moved'(다른 기기에서 먼저 고침) | 'key'(열쇠를 못 쓰게 됨)
  let saveTimer = 0;
  const uploaded = new Set(); // 이번에 이미 올린 그림 경로 (되돌리기에 대비해 보관분은 지우지 않는다)

  const canAutoSave = () => github || direct || !!siteDir;

  // 맨 아래 "Updated" 날짜를 이번 달로 맞춘다.
  const stampUpdated = () => {
    if (state.meta.updated === monthStamp()) return;
    state.meta.updated = monthStamp();
    paint();
  };

  // 지금 내용을 쓴다: 새로 쓰이게 된 그림 파일 먼저, 그다음 cv.json.
  const writeOut = async () => {
    if (github) {
      // GitHub: 새 그림 파일과 cv.json 을 저장 기록 하나로 올린다.
      const used = usedSources();
      const files = [...pending].filter(([src]) => used.has(src) && !uploaded.has(src));
      const snapshot = str(state);
      await ghCommit([...files, ['data/cv.json', JSON.stringify(JSON.parse(snapshot), null, 2) + '\n']]);
      for (const [src] of files) uploaded.add(src);
      return snapshot;
    }
    const put = direct ? putDirect : (path, body) => writeFile(path.split('/'), body);
    const used = usedSources();
    for (const [src, blob] of [...pending]) {
      if (!used.has(src) || uploaded.has(src)) continue;
      await put(src, blob);
      uploaded.add(src);
    }
    const snapshot = str(state);
    await put('data/cv.json', JSON.stringify(JSON.parse(snapshot), null, 2) + '\n');
    return snapshot;
  };

  // 저장이 겹치지 않게 하나씩 처리하고, 그 사이에 또 바뀌었으면 끝난 뒤 한 번 더 쓴다.
  const runSave = async () => {
    if (!canAutoSave()) return;
    if (saving) { saveAgain = true; return; }
    saving = true;
    saveMark = 'saving';
    updateBar();
    let failed = '';
    do {
      saveAgain = false;
      try {
        stampUpdated();
        const snapshot = await writeOut();
        savedStr = snapshot;
        CV.published = CV.normalize(JSON.parse(snapshot));
        baseFp = fingerprint(str(CV.published));
      } catch (error) {
        failed = 'failed';
        if (github && error && error.moved) failed = 'moved';
        if (github && error && error.status === 401) { failed = 'key'; forgetKey(); }
        if (!github && !direct) siteDir = null; // 고른 폴더에 더는 쓸 수 없으면 다음 저장 때 다시 묻는다
        break;
      }
    } while (saveAgain);
    saving = false;
    saveMark = failed;
    saveDraft();
    updateBar();
  };

  // 바뀔 때마다 부른다. GitHub 에 저장할 때는 잇달아 고친 것을 한 번에 올리도록 잠깐 기다린다.
  const autoSave = () => {
    if (!canAutoSave()) return;
    if (!github) { runSave(); return; }
    saveMark = 'saving';
    updateBar();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(runSave, 2500);
  };

  // 아래 막대의 "저장". 바로 저장되는 길이 있으면 그 길로 다시 쓰고(평소에는 누를 일이 없다),
  // 없으면 사이트 폴더를 한 번 고르게 하거나 cv.json 하나로 내려받는다.
  const saveSite = async () => {
    if (canAutoSave()) { clearTimeout(saveTimer); await runSave(); return; }
    stampUpdated();

    const where = canPickFolder ? await ensureFolder() : 'fail';
    if (where === 'cancel') { note = '저장하지 않음'; updateBar(); return; }
    if (where === 'wrong') {
      note = '고른 폴더에 이 사이트의 파일이 없음 (index.html · data 가 든 폴더를 골라야 함) · 저장하지 않음';
      updateBar();
      return;
    }
    if (where === 'ok') { await runSave(); return; } // 이제부터는 바꿀 때마다 그 폴더에 저장된다

    // 폴더에 쓸 수 없는 브라우저: 고른 그림을 cv.json 안에 넣어 파일 하나로 내려받는다.
    const urls = new Map();
    const used = usedSources();
    for (const [src, blob] of pending) if (used.has(src)) urls.set(src, await toDataUrl(blob));
    eachImage((src) => urls.get(src) || src);
    await clearPending();
    download(JSON.stringify(state, null, 2) + '\n');
    note = 'cv.json 을 내려받음 → 사이트 폴더의 data 안에 덮어쓰기';
    paint();

    // 사이트의 data/cv.json 과 같아졌으면 임시 저장본은 더 필요 없다.
    try {
      const res = await fetch('data/cv.json', { cache: 'no-store' });
      if (res.ok) {
        const fresh = CV.normalize(await res.json());
        if (str(fresh) === str(state)) { CV.published = fresh; baseFp = fingerprint(str(fresh)); }
      }
    } catch { /* 확인 못 해도 내려받기는 끝났다 */ }
    saveDraft();
    updateBar();
  };

  /* ---------- 고른 사진 · 로고 파일 다듬기 ---------- */

  // 항목에 붙이는 그림은 두 종류다. 창의 글자와 저장 방식만 다르다.
  const KINDS = {
    photos: { word: '사진', many: true, pick: '+ 사진 파일 고르기' },
    logo: { word: '로고', many: false, key: 'logo', pick: '로고 파일 고르기' },
    hero: { word: '배경 사진', many: false, key: 'image', pick: '배경 사진 파일 고르기' },
  };

  // 그림을 긴 변 max 이하로 줄여 다시 만든다. JPEG 는 투명한 곳을 흰색으로 채우고, PNG 는 투명한 채로 둔다.
  const shrink = async (file, max, type) => {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext('2d');
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), type, 0.85);
    });
    return { blob, w: canvas.width, h: canvas.height };
  };

  // 파일 이름에 쓸 글자만 남긴다 (영문 소문자·숫자).
  const slug = (text) =>
    String(text || '').normalize('NFKD').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

  // 고른 파일을 웹용으로 줄이고, 사이트 안에서 쓸 경로(이름)를 자동으로 정한다. 아직 어디에도 쓰지 않는다.
  //  사진: 긴 변 1800px JPEG            → assets/photos/섹션-항목-xxxx.jpg
  //  로고: 긴 변 600px PNG(투명 유지) 또는 SVG 그대로 → assets/logos/이름-xxxx.png
  //  배경 사진: 긴 변 2000px JPEG      → assets/photos/background-xxxx.jpg
  const prepare = async (file, path, kind, n) => {
    const item = getAt(path);
    const title = slug(item.title || item.label);
    const tail = Date.now().toString(36) + n;
    if (kind.many) {
      const made = await shrink(file, 1800, 'image/jpeg');
      const base = slug(`${sectionOf(path).id}-${title}`) || 'photo';
      return { src: `assets/photos/${base}-${tail}.jpg`, blob: made.blob, w: made.w, h: made.h };
    }
    if (kind.key === 'image') { // 맨 위 배경 사진
      const made = await shrink(file, 2000, 'image/jpeg');
      return { src: `assets/photos/background-${tail}.jpg`, blob: made.blob };
    }
    const base = title || 'logo';
    if (file.type === 'image/svg+xml') return { src: `assets/logos/${base}-${tail}.svg`, blob: file };
    return { src: `assets/logos/${base}-${tail}.png`, blob: (await shrink(file, 600, 'image/png')).blob };
  };

  /* ---------- cv.json 불러오기 ---------- */

  const importFile = () => {
    const input = h('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data || typeof data !== 'object' || !data.profile || !Array.isArray(data.sections)) throw new Error('shape');
        change(`'${file.name}' 불러옴`, () => { state = CV.normalize(data); });
      } catch {
        note = `CV 파일이 아님: ${file.name}`;
        updateBar();
      }
    });
    input.click();
  };

  /* ---------- 입력 창 ---------- */

  const button = (label, cls) => {
    const b = h('button', 'ed-btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    return b;
  };

  const readField = (f, input) => {
    if (f.type === 'check') return input.checked;
    const raw = input.value;
    if (f.type === 'tags') return raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (f.type === 'lines') return raw.split('\n').map((s) => s.trim()).filter(Boolean);
    const s = raw.trim();
    return f.key === 'href' || f.key === 'link' ? s.replace(/^www\./i, 'https://www.') : s;
  };

  const openForm = (title, fields, values, onSave) => {
    const dlg = h('dialog', 'ed-dialog');
    const inputs = [];

    const body = h('div', 'ed-fields', fields.map((f) => {
      const v = values ? values[f.key] : undefined;
      let input;
      if (f.type === 'check') {
        input = h('input');
        input.type = 'checkbox';
        input.checked = !!v;
        input.id = 'ed-f-' + f.key;
        inputs.push([f, input]);
        return h('div', 'ed-field', h('label', 'ed-check', input, f.label));
      }
      if (f.type === 'select') {
        input = h('select', '', f.options.map(([value, label]) => {
          const option = h('option', '', label);
          option.value = value;
          return option;
        }));
        input.value = v || f.options[0][0];
      } else if (f.type === 'textarea' || f.type === 'lines') {
        input = h('textarea');
        input.rows = f.rows || 3;
        input.value = f.type === 'lines' ? (Array.isArray(v) ? v.join('\n') : '') : (v || '');
      } else {
        input = h('input');
        input.type = 'text';
        input.value = f.type === 'tags' ? (Array.isArray(v) ? v.join(', ') : (v || '')) : (v || '');
      }
      input.id = 'ed-f-' + f.key;
      if (f.ph) input.placeholder = f.ph;
      if (f.required) input.required = true;
      inputs.push([f, input]);

      const label = h('label', '', f.label);
      label.htmlFor = input.id;
      return h('div', 'ed-field', label, input);
    }));

    const cancel = button('취소');
    cancel.addEventListener('click', () => dlg.close());
    const save = button('저장', 'primary');
    save.type = 'submit';

    const form = h('form', '', h('h3', '', title), body, h('div', 'ed-actions', cancel, save));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const out = {};
      for (const [f, input] of inputs) out[f.key] = readField(f, input);
      dlg.close();
      onSave(out);
    });

    dlg.append(form);
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
    inputs[0][1].focus();
  };

  // 둘 중 하나를 고르는 창. Esc 로 닫으면 onEsc(따로 안 주면 첫 번째 선택)로 본다.
  const ask = (message, options, onEsc) => new Promise((resolve) => {
    const dlg = h('dialog', 'ed-dialog');
    let done = false;
    const finish = (key) => {
      if (done) return;
      done = true;
      if (dlg.open) dlg.close();
      dlg.remove();
      resolve(key);
    };
    const actions = h('div', 'ed-actions', options.map(([key, label], i) => {
      const b = button(label, i === 0 ? 'primary' : '');
      b.addEventListener('click', () => finish(key));
      return b;
    }));
    dlg.append(h('p', 'ed-msg', message), actions);
    dlg.addEventListener('close', () => finish(onEsc || options[0][0]));
    document.body.append(dlg);
    dlg.showModal();
  });

  /* ---------- 항목에 붙이는 사진 · 로고 창 ---------- */

  // kindName: 'photos'(항목 사진 여러 장, 설명 있음) · 'logo'(항목 로고 한 장) · 'hero'(맨 위 배경 사진 한 장)
  // 파일만 고르면 된다. 이름과 저장 위치는 알아서 정하고, 실제 파일은 아래 막대의 "저장"을 누를 때 쓴다.
  const openImages = (path, kindName) => {
    const kind = KINDS[kindName];
    const item = getAt(path);
    const before = kind.many
      ? (Array.isArray(item.images) ? item.images : [])
      : (item[kind.key] ? [{ src: item[kind.key] }] : []);
    const list = CV.clone(before);

    const who = kindName === 'hero' ? '' : nameOf(item); // 창 제목과 안내에 쓸 항목 이름
    const staged = new Map(); // 이 창에서 방금 고른 파일: 경로 → { blob, url }
    const show = (src) => (staged.has(src) ? staged.get(src).url : CV.imageSrc(src));

    const dlg = h('dialog', 'ed-dialog');
    const rows = h('div', 'ed-photos');
    const tools = h('div', 'ed-photo-tools');
    const msg = h('p', 'ed-hint');
    const say = (text) => { msg.textContent = text; };

    const swap = (i, j) => { [list[i], list[j]] = [list[j], list[i]]; draw(); };

    const draw = () => {
      rows.replaceChildren(...list.map((im, i) => {
        const thumb = new Image();
        thumb.alt = '';
        thumb.src = show(im.src);
        if (kindName === 'logo') thumb.className = 'contain'; // 로고는 잘리지 않게

        let cap = null;
        let order = null;
        if (kind.many) {
          cap = h('input');
          cap.type = 'text';
          cap.placeholder = '사진 아래에 보일 설명 (비워도 됨)';
          cap.setAttribute('aria-label', '사진 아래에 보일 설명');
          cap.value = im.caption || '';
          cap.addEventListener('input', () => { im.caption = cap.value; });

          const up = button('↑');
          up.title = '앞으로';
          up.disabled = i === 0;
          up.addEventListener('click', () => swap(i, i - 1));
          const down = button('↓');
          down.title = '뒤로';
          down.disabled = i === list.length - 1;
          down.addEventListener('click', () => swap(i, i + 1));
          order = [up, down];
        }
        const del = button('삭제', 'danger');
        del.addEventListener('click', () => { list.splice(i, 1); draw(); });

        return h('div', 'ed-photo' + (kind.many ? '' : ' wide'), thumb,
          h('div', 'ed-photo-main', cap),
          h('div', 'ed-photo-btns', order, del));
      }));
      if (!list.length) rows.append(h('p', 'ed-hint', `아직 ${kind.word}${kind.many ? '이' : '가'} 없습니다.`));
      drawTools();
    };

    // 파일 고르기. 고르면 바로 위 목록에 나타난다.
    const input = h('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = kind.many;
    input.hidden = true;
    input.addEventListener('change', async () => {
      const files = [...input.files];
      input.value = '';
      if (!files.length) return;
      // 고른 파일을 다 넣을 때까지는 저장을 누를 수 없게 한다. (넣는 도중에 저장하면 그 파일이 빠진다.)
      save.disabled = true;
      say('넣는 중…');
      const failed = [];
      for (const [n, file] of files.entries()) {
        try {
          const made = await prepare(file, path, kind, n);
          staged.set(made.src, { blob: made.blob, url: URL.createObjectURL(made.blob) });
          if (!kind.many) list.length = 0;
          list.push(made.w ? { src: made.src, w: made.w, h: made.h } : { src: made.src });
        } catch {
          failed.push(file.name);
        }
      }
      say(failed.length ? `그림 파일이 아니라서 넣지 못함: ${failed.join(', ')}` : '');
      save.disabled = false;
      draw();
    });

    const drawTools = () => {
      const pick = button(kind.pick);
      pick.addEventListener('click', () => input.click());
      const kids = [pick, input];

      // 로고: 다른 항목에 이미 넣은 로고를 눌러서 그대로 쓸 수 있다.
      if (kindName === 'logo') {
        const current = list[0] ? list[0].src : '';
        const others = [...new Set(state.sections.flatMap((s) => s.items.map((it) => it.logo)))]
          .filter((src) => src && src !== current);
        if (others.length) {
          kids.push(h('div', 'ed-reuse',
            h('p', 'ed-hint', '이미 넣은 로고에서 고르기'),
            h('div', 'ed-reuse-list', others.map((src) => {
              const img = new Image();
              img.alt = '';
              img.src = CV.imageSrc(src);
              const b = h('button', '', img);
              b.type = 'button';
              b.title = '이 로고 쓰기';
              b.addEventListener('click', () => { list.length = 0; list.push({ src }); draw(); });
              return b;
            }))));
        }
      }
      tools.replaceChildren(...kids);
    };

    const cancel = button('취소');
    cancel.addEventListener('click', () => dlg.close());
    const save = button('저장', 'primary');
    save.addEventListener('click', async () => {
      // 이 창에서 고른 파일 가운데 남아 있는 것만 보관한다.
      const blobs = list.filter((im) => staged.has(im.src)).map((im) => [im.src, staged.get(im.src).blob]);
      dlg.close();
      for (const [src, blob] of blobs) await holdFile(src, blob);

      if (!kind.many) {
        const src = list[0] ? String(list[0].src || '').trim() : '';
        if (src === (item[kind.key] || '')) return;
        change(`${who ? `'${who}' ` : ''}${kind.word} ${src ? '넣음' : '뺌'}`, () => {
          const target = getAt(path);
          if (src) target[kind.key] = src; else delete target[kind.key];
        });
        return;
      }

      const images = list
        .map((im) => {
          const out = { src: String(im.src || '').trim() };
          const caption = String(im.caption || '').trim();
          if (caption) out.caption = caption;
          if (im.w > 0 && im.h > 0) { out.w = im.w; out.h = im.h; }
          return out;
        })
        .filter((im) => im.src);
      if (str(images) === str(before)) return;
      change(`'${who}' 사진 ${images.length}장`, () => {
        const target = getAt(path);
        if (images.length) target.images = images; else delete target.images;
      });
    });

    dlg.append(
      h('h3', '', who ? `${who} ${kind.word}` : `맨 위 ${kind.word}`),
      h('div', 'ed-fields', rows, tools, msg),
      h('div', 'ed-actions', cancel, save));
    dlg.addEventListener('close', () => {
      dlg.remove();
      for (const { url } of staged.values()) URL.revokeObjectURL(url);
    });
    document.body.append(dlg);
    draw();
    dlg.showModal();
  };

  /* ---------- 화면에 편집 버튼 붙이기 ---------- */

  const act = (label, action, path, hint) => {
    const b = button(label);
    b.dataset.ed = action;
    if (path) b.dataset.path = path;
    if (hint) { b.title = hint; b.setAttribute('aria-label', hint); }
    return b;
  };

  const decorate = () => {
    document.querySelectorAll('.ed-ctl, .ed-add, .ed-add-wrap').forEach((n) => n.remove());

    document.querySelectorAll('[data-path]').forEach((node) => {
      const path = node.dataset.path;
      const kind = kindOf(path);
      const strip = h('div', 'ed-ctl');

      if (kind === 'profile' || kind === 'meta') {
        strip.append(act(KIND_NAME[kind] + ' 수정', 'edit', path));
        if (kind === 'profile') strip.append(act('배경 사진', 'hero', path, '맨 위 배경 사진 바꾸기'));
      } else {
        const [listPath, i] = split(path);
        const up = act('↑', 'up', path, '위로 이동');
        const down = act('↓', 'down', path, '아래로 이동');
        up.disabled = i === 0;
        down.disabled = i === getAt(listPath).length - 1;
        const prefix = kind === 'section' ? '섹션 ' : '';
        if (kind === 'item') {
          const n = Array.isArray(getAt(path).images) ? getAt(path).images.length : 0;
          strip.append(act(n ? `사진 ${n}` : '사진', 'photos', path, '이 항목에 붙일 사진과 설명'));
        }
        strip.append(up, down, act(prefix + '수정', 'edit', path), act(prefix + '삭제', 'del', path));
      }

      const slot = [...node.querySelectorAll('[data-ctl-slot]')].find((s) => s.closest('[data-path]') === node);
      if (slot) slot.append(strip);
      else if (kind === 'contact') node.append(strip);
      else node.prepend(strip);
    });

    document.querySelectorAll('[data-list]').forEach((node) => {
      const listPath = node.dataset.list;
      const kind = kindOf(listPath);
      const label = kind === 'item' ? `+ ${sectionOf(listPath).title || ''} 항목 추가` : `+ ${KIND_NAME[kind]} 추가`;
      const b = act(label, 'add', listPath);
      b.className = 'ed-add';
      if (kind === 'section') node.after(h('div', 'ed-add-wrap wrap', b));
      else if (addsOnTop(listPath)) node.before(b);
      else node.after(b);
    });
  };

  /* ---------- 아래쪽 도구 막대 ---------- */

  const buildBar = () => {
    const status = h('span', 'ed-status');
    status.setAttribute('aria-live', 'polite');
    const save = act('저장', 'save', '', '사이트 폴더에 저장 (평소에는 바꿀 때마다 저절로 저장됨)');
    save.classList.add('primary');
    bar = h('div', 'ed-bar', status,
      act('되돌리기', 'undo', '', '방금 한 일 되돌리기 (Ctrl/⌘+Z)'),
      act('미리보기', 'preview'),
      act('파일 불러오기', 'import', '', '따로 보관해 둔 cv.json 불러오기'),
      act('처음으로', 'reset', '', '편집 화면을 열었을 때의 내용으로 되돌리기'),
      save,
      act('편집 끝내기', 'exit'),
      github ? act('로그아웃', 'logout', '', '이 브라우저에서 열쇠를 지우고 나가기') : null);
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', '편집 도구');
    document.body.append(bar);
  };

  const updateBar = () => {
    let tail;
    if (saveMark === 'saving') tail = '저장 중…';
    else if (saveMark === 'moved') tail = '저장하지 못함 · 다른 기기에서 먼저 고쳤습니다. 새로고침하세요';
    else if (saveMark === 'key') tail = '저장하지 못함 · 열쇠가 만료되었거나 폐기되었습니다. 새로고침해서 다시 로그인하세요';
    else if (saveMark === 'failed') {
      if (github) tail = '저장하지 못함 · 인터넷 연결을 확인하세요';
      else tail = direct ? '저장하지 못함 · "CV 편집 열기" 창이 꺼졌는지 확인' : '저장하지 못함';
    } else if (str(state) === savedStr) tail = github ? '저장됨 · 1분쯤 뒤 사이트에 반영' : '저장됨';
    else tail = dirty() ? '아직 저장 전' : '사이트와 같음';
    bar.querySelector('.ed-status').textContent = [note, tail].filter(Boolean).join(' · ');
    bar.querySelector('.ed-status').classList.toggle('bad', ['failed', 'moved', 'key'].includes(saveMark));
    bar.querySelector('[data-ed="undo"]').disabled = !undo.length;
    bar.querySelector('[data-ed="reset"]').disabled = atOrigin();
    bar.querySelector('[data-ed="preview"]').textContent = preview ? '편집 계속' : '미리보기';
    document.body.classList.toggle('ed-preview', preview);
  };

  // 화면을 그릴 때마다(주소가 바뀌어 다시 그릴 때 포함) 편집 버튼을 다시 붙인다.
  CV.afterRender = () => {
    if (!bar) return;
    if (preview) document.querySelectorAll('.ed-ctl, .ed-add, .ed-add-wrap').forEach((n) => n.remove());
    else decorate();
    updateBar();
  };

  const paint = () => {
    CV.normalize(state);
    CV.render(state, { edit: !preview });
  };

  const exit = () => {
    const url = new URL(location.href);
    url.searchParams.delete('edit');
    location.href = url.pathname + url.search + url.hash;
  };

  /* ---------- 누르기 · 단축키 ---------- */

  const ACTIONS = {
    up: (path) => move(path, -1),
    down: (path) => move(path, 1),
    edit, add,
    photos: (path) => openImages(path, 'photos'),
    logo: (path) => openImages(path, 'logo'),
    hero: () => openImages('profile', 'hero'),
    del: remove,
    undo: undoLast,
    save: saveSite,
    logout: () => logout(),
    import: importFile,
    reset,
    preview: () => { preview = !preview; paint(); },
    exit,
  };

  document.addEventListener('click', (event) => {
    const b = event.target.closest('[data-ed]');
    if (!b || b.disabled) return;
    event.preventDefault();
    const run = ACTIONS[b.dataset.ed];
    if (run) run(b.dataset.path || b.dataset.target);
  });

  document.addEventListener('keydown', (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.key.toLowerCase() !== 'z') return;
    if (document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
    event.preventDefault();
    undoLast();
  });

  /* ---------- 시작 ---------- */

  (async () => {
    await probeDirect(); // 내 컴퓨터의 편집용 서버로 열었는지

    // 인터넷에 올린 사이트와 연결되어 있으면, 수정은 그 저장소에 직접 한다.
    if (GH.repo) {
      CV.render(CV.published);
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
      if (local && !metaOf('cv-api')) {
        // 내 컴퓨터에서 연 경우. 여기서 따로 고치면 인터넷 쪽과 내용이 갈라지므로, 인터넷 쪽 편집 화면으로 보낸다.
        const go = await ask('수정은 인터넷에 올린 사이트에서 합니다. 그쪽 편집 화면을 열까요?',
          [['open', '편집 화면 열기'], ['stay', '닫기']], 'stay');
        if (go === 'open' && GH.site) location.href = GH.site.replace(/\/?$/, '/') + '?edit';
        return;
      }
      if (!(await login())) { exit(); return; }
      try {
        CV.published = await ghLoad();
      } catch {
        await ask('사이트 내용을 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.', [['ok', '닫기']]);
        exit();
        return;
      }
      github = true;
      direct = false;
    }

    const published = str(CV.published);
    baseFp = fingerprint(published);
    state = CV.clone(CV.published);
    origin = CV.clone(CV.published);
    await loadPending(); // 저장 전에 골라 둔 사진·로고
    CV.render(state);

    // 이 브라우저에 편집하던 내용이 남아 있으면 이어서 한다.
    const draft = readDraft();
    if (draft && draft.data && str(CV.normalize(draft.data)) !== published) {
      const keep = draft.base === baseFp || (await ask(
        '이 브라우저에 편집하던 내용이 남아 있는데, 그 뒤로 사이트 내용이 바뀌었습니다. 어느 쪽에서 시작할까요?',
        [['draft', '편집하던 내용'], ['site', '지금 사이트 내용']])) === 'draft';
      if (keep) { state = draft.data; note = '편집하던 내용을 이어서 엶'; }
    }
    await prunePending();

    document.body.classList.add('is-editing');
    buildBar();
    saveDraft();
    paint();
    // 지난번에 끝까지 저장되지 못하고 남은 내용이 있으면 지금 저장한다.
    if (dirty()) runSave();
  })();
})();
