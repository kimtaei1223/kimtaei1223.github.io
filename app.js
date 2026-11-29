/* CV 사이트: data/cv.json 을 읽어 화면을 그린다. 외부 라이브러리·빌드 단계 없음.
   - 사진이 붙은 항목은 마우스를 올리면(터치·키보드는 누르면) 칸이 아래로 펼쳐져 사진 줄이 보인다.
   - 주소 끝에 ?edit 를 붙이면 편집 모드(edit.js)가 켜진다. */
(() => {
  'use strict';

  const DATA_URL = 'data/cv.json';
  const $ = (sel) => document.querySelector(sel);

  // 편집 모드와 함께 쓰는 것들. 아래에서 채운다.
  const CV = { published: null, srcMap: {}, afterRender: null };
  window.CV = CV;

  // 아이콘 선 그림 (Lucide, ISC 라이선스).
  const ICONS = {
    email: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
    location: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
    linkedin: '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect width="4" height="12" x="2" y="9"/><circle cx="4" cy="4" r="2"/>',
    github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    award: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  };
  const CONTACT_TYPES = ['email', 'location', 'linkedin', 'github', 'phone', 'link'];

  /* ---------- 작은 도구 ---------- */

  // 요소 만들기. 글자는 항상 텍스트로 들어가므로 데이터에 든 HTML 은 실행되지 않는다.
  const h = (tag, cls, ...kids) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    for (const kid of kids.flat()) {
      if (kid == null || kid === false || kid === '') continue;
      node.append(kid);
    }
    return node;
  };

  // 값이 비어 있으면 요소를 만들지 않는다.
  const txt = (tag, cls, value) => {
    const s = value == null ? '' : String(value).trim();
    return s ? h(tag, cls, s) : null;
  };

  const icon = (name, size = 12) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const attrs = {
      viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    };
    for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
    svg.innerHTML = ICONS[name] || ICONS.link; // 위에 적힌 고정 문자열만 들어간다
    return svg;
  };

  // 링크 주소 확인: http(s)·mailto·tel·사이트 안 경로만 허용.
  const href = (value) => {
    const s = String(value || '').trim();
    if (!s) return '';
    if (/^(https?:|mailto:|tel:)/i.test(s)) return s;
    if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return '';
    return s;
  };

  // 사진 주소. 편집 모드에서 방금 넣은 사진은 srcMap 의 임시 주소로 보여 준다.
  const imageSrc = (value) => {
    const s = String(value || '').trim();
    if (CV.srcMap[s]) return CV.srcMap[s];
    return /^data:image\//i.test(s) ? s : href(s);
  };

  const imagesOf = (it) =>
    Array.isArray(it.images) ? it.images.filter((im) => im && imageSrc(im.src)) : [];

  const clone = (value) => JSON.parse(JSON.stringify(value));

  // 빠진 칸을 채워 어떤 cv.json 이 와도 그릴 수 있게 한다.
  const normalize = (raw) => {
    const d = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    if (!d.meta || typeof d.meta !== 'object') d.meta = {};
    if (!d.profile || typeof d.profile !== 'object') d.profile = {};
    for (const key of ['lines', 'interests', 'contact']) {
      if (!Array.isArray(d.profile[key])) d.profile[key] = [];
    }
    if (!Array.isArray(d.sections)) d.sections = [];
    d.sections = d.sections.filter((s) => s && typeof s === 'object');
    d.sections.forEach((s, i) => {
      if (!Array.isArray(s.items)) s.items = [];
      s.items = s.items.map((it) => (it && typeof it === 'object' ? it : {}));
      if (!s.id) s.id = 'section-' + (i + 1);
    });
    return d;
  };

  /* ---------- 항목 모양 5가지 ---------- */

  const tags = (list) =>
    Array.isArray(list) && list.length ? h('div', 'tags', list.map((t) => h('span', 'tag', String(t)))) : null;

  // 로고 그림의 바탕이 투명한지 본다(작게 줄여 투명한 점이 충분한지 센다).
  // 어두운 섹션에서 투명 로고는 흰색으로 바꿔 보여 주고, 아니면 흰 칸 위에 놓는다(style.css).
  // 확인할 수 없으면(다른 사이트의 그림 등) 바탕이 칠해진 것으로 본다.
  const hasClearBackground = (img) => {
    try {
      const n = 16;
      const c = document.createElement('canvas');
      c.width = n; c.height = n;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, n, n);
      const px = g.getImageData(0, 0, n, n).data;
      let clear = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i] < 32) clear++;
      return clear >= n;
    } catch (e) {
      return false;
    }
  };

  // 제목 앞에 놓이는 로고 칸. 로고를 쓰는 섹션에서만 만든다.
  // 편집 모드에서는 이 칸이 버튼이 되어, 누르면 로고를 넣거나 바꾼다.
  const logoTile = (it, ctx) => {
    if (!ctx.logos) return null;
    const src = imageSrc(it.logo);
    const tile = h(ctx.edit ? 'button' : 'span', 'logo' + (src ? '' : ' empty'));
    const hint = () => { if (ctx.edit) tile.textContent = '+ 로고'; };
    if (src) {
      const img = new Image();
      img.alt = ''; // 바로 옆에 학교 이름이 글자로 있다
      img.onerror = () => { tile.classList.add('empty'); img.remove(); hint(); };
      img.onload = () => { if (!hasClearBackground(img)) tile.classList.add('boxed'); };
      img.src = src;
      tile.append(img);
    } else {
      hint();
    }
    if (ctx.edit) {
      tile.type = 'button';
      tile.title = '로고 넣기 · 바꾸기';
      tile.dataset.ed = 'logo';
      tile.dataset.target = ctx.path;
    }
    return tile;
  };

  // 각 함수는 (항목, { data, edit, path, logos }) 를 받는다.
  const ITEM = {
    // 기간 | [로고] 제목·소속·역할·설명·비고·태그 | 지역
    timeline(it, ctx) {
      const logo = logoTile(it, ctx);
      return h('div', 'row tl' + (it.location ? ' has-loc' : ''),
        h('p', 't-date', it.date || ''),
        h('div', 't-body' + (logo ? ' with-logo' : ''),
          logo,
          h('div', 't-main',
            txt('p', 't-title', it.title),
            // 수상: 트로피 아이콘이 붙은 눈에 띄는 표시
            String(it.award || '').trim() ? h('p', 't-award', icon('award', 14), h('span', '', String(it.award).trim())) : null,
            txt('p', 't-sub', it.subtitle),
            txt('p', 't-role', it.role),
            txt('p', 't-desc', it.description),
            txt('p', 't-note', it.note),
            tags(it.tags))),
        txt('p', 't-loc', it.location));
    },

    // 논문: 제목 / 저자 / 상태 · 학회 / 태그
    publications(it, { data }) {
      // 본인 이름은 굵게. 표기가 조금 달라도(Taei Kim / Tae-I Kim) 같은 사람으로 본다.
      const plain = (name) => String(name || '').replace(/^\*/, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      const me = plain(data.profile.name);
      const names = (Array.isArray(it.authors) ? it.authors : String(it.authors || '').split(','))
        .map((a) => String(a).trim()).filter(Boolean);
      const authors = [];
      names.forEach((name, i) => {
        if (i) authors.push(h('span', 'sep', ', '));
        const mine = me && plain(name) === me;
        authors.push(h('span', mine ? 'me' : '', name));
      });

      let title = null;
      if (it.title) {
        const url = href(it.link);
        if (url) {
          const a = h('a', '', String(it.title));
          a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
          title = h('p', 'p-title', a);
        } else {
          title = h('p', 'p-title', String(it.title));
        }
      }

      const meta = it.status || it.venue
        ? h('div', 'p-meta',
            txt('span', 'p-status', it.status),
            it.status && it.venue ? h('span', 'p-dot', '·') : null,
            txt('span', 'p-venue', it.venue))
        : null;

      return h('div', 'row pub', title, authors.length ? h('p', 'p-authors', authors) : null, meta, tags(it.tags));
    },

    // 날짜 / 제목 / 세부 내용
    list(it) {
      return h('div', 'row',
        txt('p', 'l-date', it.date), txt('p', 't-title', it.title), txt('p', 'l-detail', it.detail));
    },

    // 분류 / 내용 (2열)
    grid(it) {
      return h('div', 'kv', txt('p', 'kv-label', it.label), txt('p', 'kv-val', it.value));
    },

    // 이름 | 내용
    pairs(it) {
      return h('div', 'row pair', h('p', 'pr-label', it.label || ''), txt('p', 'pr-val', it.value));
    },
  };

  /* ---------- 항목에 붙는 사진 줄 ---------- */

  // 사진 한 장을 크게 본다. ← → 로 넘기고 Esc·바깥 누르기로 닫는다.
  const lightbox = (imgs, start) => {
    const dlg = h('dialog', 'lightbox');
    const img = new Image();
    const cap = h('p', 'lb-cap');
    let k = start;
    const show = (n) => {
      k = (n + imgs.length) % imgs.length;
      img.src = imageSrc(imgs[k].src);
      img.alt = imgs[k].caption || '';
      cap.textContent = [imgs.length > 1 ? `${k + 1} / ${imgs.length}` : '', imgs[k].caption || '']
        .filter(Boolean).join('  ·  ');
    };
    const btn = (cls, label, text, fn) => {
      const b = h('button', cls, text);
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.addEventListener('click', fn);
      return b;
    };
    const shut = () => { dlg.close(); dlg.remove(); };
    dlg.append(img, cap, btn('lb-x', 'Close', '×', shut));
    if (imgs.length > 1) {
      dlg.append(btn('lb-prev', 'Previous image', '←', () => show(k - 1)),
        btn('lb-next', 'Next image', '→', () => show(k + 1)));
    }
    dlg.addEventListener('click', (e) => { if (e.target === dlg) shut(); });
    dlg.addEventListener('keydown', (e) => {
      if (imgs.length < 2) return;
      if (e.key === 'ArrowLeft') show(k - 1);
      if (e.key === 'ArrowRight') show(k + 1);
    });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    show(start);
    dlg.showModal();
  };

  // 마우스로 잡고 가로로 끌어서 넘긴다. (터치·트랙패드는 브라우저가 알아서 넘긴다.)
  const dragScroll = (el) => {
    let id = null, startX = 0, startLeft = 0, moved = false;
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      id = e.pointerId; startX = e.clientX; startLeft = el.scrollLeft; moved = false;
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - startX;
      if (!moved) {
        if (Math.abs(dx) < 5) return;
        moved = true;
        el.setPointerCapture(id);
        el.classList.add('dragging');
      }
      el.scrollLeft = startLeft - dx;
    });
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      el.classList.remove('dragging');
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    // 끌고 난 직후의 클릭이 "크게 보기"로 이어지지 않게 막는다.
    el.addEventListener('click', (e) => {
      if (!moved) return;
      moved = false;
      e.preventDefault();
      e.stopPropagation();
    }, true);
  };

  // 사진은 항목이 화면 근처에 왔을 때 받아 둔다. 펼칠 때는 이미 준비되어 있다.
  const loadShots = (row) => {
    row.querySelectorAll('img[data-src]').forEach((img) => {
      img.src = img.dataset.src;
      delete img.dataset.src;
    });
  };
  const shotWatcher = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          loadShots(entry.target);
          shotWatcher.unobserve(entry.target);
        }
      }, { rootMargin: '400px' })
    : null;

  let shotSeq = 0;
  const attachShots = (node, it) => {
    const imgs = imagesOf(it);
    if (!imgs.length) return;
    const id = 'shots-' + (++shotSeq);
    const count = imgs.length === 1 ? '1 image' : imgs.length + ' images';

    // 줄 전체를 덮는 버튼. 터치·키보드에서 펼치고 접는 데 쓴다.
    const toggle = h('button', 'more', h('span', '', count), icon('chevron', 11));
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', id);
    toggle.setAttribute('aria-label', `${it.title || it.label || 'Item'}: ${count}`);

    const strip = h('div', 'shots', imgs.map((im, k) => {
      const img = new Image();
      img.alt = im.caption || '';
      img.draggable = false;
      img.decoding = 'async';
      if (im.w > 0 && im.h > 0) { img.width = im.w; img.height = im.h; } // 받기 전에도 자리를 잡아 둔다
      img.dataset.src = imageSrc(im.src);

      const b = h('button', 'shot-btn', img);
      b.type = 'button';
      b.setAttribute('aria-label', `Enlarge image ${k + 1} of ${imgs.length}`);
      b.addEventListener('click', () => lightbox(imgs, k));

      const fig = h('figure', 'shot', b, txt('figcaption', '', im.caption));
      img.addEventListener('error', () => {
        fig.classList.add('broken');
        b.disabled = true;
        b.replaceChildren(h('span', 'shot-missing', String(im.src)));
      });
      return fig;
    }));
    dragScroll(strip);

    const panel = h('div', 'shots-wrap', h('div', 'shots-clip', strip));
    panel.id = id;

    (node.querySelector('.t-main') || node).append(toggle);
    node.append(panel);
    node.classList.add('has-more');
    if (shotWatcher) shotWatcher.observe(node); else loadShots(node);
  };

  // 마우스는 올려 두기만 해도 펼쳐지므로(CSS), 누르기는 터치·키보드에서만 펼치고 접는다.
  let lastPointer = 'mouse';
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)');
  document.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType || 'mouse'; }, true);
  document.addEventListener('click', (e) => {
    const toggle = e.target instanceof Element ? e.target.closest('button.more') : null;
    if (!toggle) return;
    if (e.detail > 0 && lastPointer === 'mouse' && canHover.matches) return;
    const row = toggle.closest('.has-more');
    const open = row.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
    if (open) loadShots(row);
  });

  /* ---------- 화면 그리기 ---------- */

  // 편집 모드에서 수정·삭제 버튼이 들어갈 자리. 평소에는 만들지 않는다.
  const slot = (edit) => {
    if (!edit) return null;
    const node = h('div', 'ctl-slot');
    node.dataset.ctlSlot = '';
    return node;
  };

  // 항목이 없는 섹션은 방문자에게 보이지 않는다(편집 모드에서는 보인다).
  const visible = (data, edit) =>
    data.sections.map((s, i) => [s, i]).filter(([s]) => edit || s.items.length);

  const renderNav = (data, edit) => {
    $('#nav-mark').textContent = data.meta.initials || '';
    $('#nav-links').replaceChildren(...visible(data, edit).map(([s]) => {
      const a = h('a', '', s.nav || s.title || s.id);
      a.href = '#' + s.id;
      return a;
    }));
  };

  const contactRow = (c, i) => {
    const type = CONTACT_TYPES.includes(c.type) ? c.type : 'link';
    const text = String(c.text || '');
    let url = href(c.href);
    if (!url && type === 'email' && text.trim()) url = 'mailto:' + text.trim();
    if (!url && type === 'phone' && text.trim()) url = 'tel:' + text.replace(/[^+\d]/g, '');

    const row = h(url ? 'a' : 'div', 'contact-row' + (text.includes('\n') ? ' multi' : ''),
      icon(type), h('span', '', text));
    if (url) {
      row.href = url;
      if (/^https?:/i.test(url)) {
        row.target = '_blank'; row.rel = 'noopener noreferrer';
        row.append(icon('external', 10));
      }
    }
    const item = h('div', 'contact-item', row);
    item.dataset.path = 'profile.contact.' + i;
    return item;
  };

  const renderHero = (data, edit) => {
    const p = data.profile;
    const hero = $('#hero');
    hero.dataset.path = 'profile';

    // 배경 사진은 주소가 바뀔 때만 다시 불러온다. 파일이 없으면 검은 배경만 남는다.
    let bg = hero.querySelector('.hero-bg');
    if (!bg) { bg = h('div', 'hero-bg'); hero.append(bg); }
    const src = imageSrc(p.image);
    if (bg.dataset.src !== src) {
      bg.dataset.src = src;
      bg.replaceChildren();
      if (src) {
        const img = new Image();
        img.onerror = () => img.remove();
        img.src = src;
        bg.append(img);
      }
    }
    const img = bg.querySelector('img');
    if (img) img.alt = p.imageAlt || '';

    const list = h('div', 'contact-list', p.contact.map((c, i) => contactRow(c || {}, i)));
    list.dataset.list = 'profile.contact';

    const inner = h('div', 'wrap hero-in',
      slot(edit),
      h('div', 'hero-grid',
        h('div', 'hero-main',
          txt('p', 'hero-label', p.label),
          txt('h1', '', p.name),
          p.lines.length ? h('div', 'hero-lines', p.lines.map((line) => h('p', '', String(line)))) : null,
          txt('p', 'hero-bio', p.bio),
          p.interests.length ? h('div', 'chips', p.interests.map((t) => h('span', 'chip', String(t)))) : null),
        p.contact.length || edit ? h('div', 'contact', h('p', 'contact-label', 'Contact'), list) : null));

    const old = hero.querySelector('.hero-in');
    if (old) old.replaceWith(inner); else hero.append(inner);
  };

  const renderSections = (data, edit) => {
    if (shotWatcher) shotWatcher.disconnect();
    const main = $('#sections');
    main.dataset.list = 'sections';
    main.replaceChildren(...visible(data, edit).map(([s, i], shown) => {
      const draw = ITEM[s.layout] || ITEM.list;
      // 로고 칸: 섹션에서 켜 두었고, 로고가 하나라도 있을 때만 줄을 맞춰 자리를 잡는다.
      // (편집 모드에서는 넣을 자리가 보여야 하므로 항상 잡는다.)
      const logos = !!s.logos && (edit || s.items.some((it) => imageSrc(it.logo)));
      const list = h('div', s.layout === 'grid' ? 'kv-grid' : 'rows', s.items.map((it, j) => {
        const path = `sections.${i}.items.${j}`;
        const node = draw(it, { data, edit, path, logos });
        node.dataset.path = path;
        attachShots(node, it);
        return node;
      }));
      list.dataset.list = `sections.${i}.items`;

      // 흰 바탕과 검은 바탕이 번갈아 나온다.
      const sec = h('section', 'sec ' + (shown % 2 ? 'dark' : 'light'),
        h('div', 'wrap',
          h('div', 'sec-head', h('h2', '', s.title || ''), h('div', 'sec-rule'), slot(edit)),
          list));
      sec.id = s.id;
      sec.dataset.path = 'sections.' + i;
      return sec;
    }));
  };

  // 내 컴퓨터에서 연 경우. 이때만 맨 아래에 "편집" 링크를 보여 준다(방문자에게는 안 보인다).
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

  const renderFoot = (data, edit) => {
    const m = data.meta;
    let editLink = null;
    if (isLocal && !edit && !new URLSearchParams(location.search).has('edit')) {
      editLink = h('a', 'foot-edit', '편집');
      editLink.href = '?edit';
    }
    const inner = h('div', 'wrap foot-in',
      h('p', '', m.footer || ''),
      h('p', '', m.updated ? 'Updated ' + m.updated : '', editLink),
      slot(edit));
    inner.dataset.path = 'meta';
    $('#foot').replaceChildren(inner);
  };

  let first = true;
  const render = (data, opts) => {
    const edit = !!(opts && opts.edit);
    if (data.meta.title) document.title = data.meta.title;
    renderNav(data, edit);
    renderHero(data, edit);
    renderSections(data, edit);
    renderFoot(data, edit);
    if (CV.afterRender) CV.afterRender();

    // 처음 그린 뒤, 주소에 #섹션이 있으면 그 자리로 간다.
    if (first) {
      first = false;
      if (location.hash.length > 1) {
        let id = location.hash.slice(1);
        try { id = decodeURIComponent(id); } catch { /* 그대로 쓴다 */ }
        const target = document.getElementById(id);
        if (target) target.scrollIntoView();
      }
    }
  };

  /* ---------- 시작 ---------- */

  Object.assign(CV, { render, normalize, clone, h, imageSrc });

  const fail = (error) => {
    const local = location.protocol === 'file:';
    $('#sections').replaceChildren(h('p', 'load-error',
      local
        ? '파일을 직접 열면 CV 데이터를 읽지 못합니다. 이 폴더에서 `python3 -m http.server` 를 실행하고 http://localhost:8000 으로 여세요.'
        : 'Could not load the CV data. Please try again later.'));
    console.error('cv.json 을 읽지 못함:', error);
  };

  const startEditor = () => {
    const css = h('link');
    css.rel = 'stylesheet'; css.href = 'edit.css';
    const js = h('script');
    js.src = 'edit.js';
    js.onerror = () => render(CV.published);
    document.head.append(css, js);
  };

  (async () => {
    try {
      const res = await fetch(DATA_URL, { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      CV.published = normalize(await res.json());
    } catch (error) {
      fail(error);
      return;
    }
    if (new URLSearchParams(location.search).has('edit')) startEditor();
    else render(CV.published);
  })();
})();
