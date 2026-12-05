/* =========================================================
   tabs/recipe.js — 레시피
   해볼 요리 · 해본 요리를 캡처 사진과 링크로 모아 둡니다.
   · 사진은 카드·꿈·일기와 같은 사진 보관함(IndexedDB)에 넣고
     앱 데이터에는 가벼운 참조('idb:<id>')만 남깁니다.
   · 상태(해볼 것 / 해본 것)는 목록·상세에서 바로 바꿀 수 있어요.
   ========================================================= */
(function () {
  'use strict';
  const T = (window.Tabs = window.Tabs || {});

  const ICON = {
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l4.2-1 9.3-9.3a2.1 2.1 0 0 0-3-3L5.2 16z"/><path d="M14.2 6.8l3 3"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.2 13.8a4.2 4.2 0 0 0 6 0l2.2-2.2a4.2 4.2 0 0 0-6-6l-1.2 1.2"/><path d="M13.8 10.2a4.2 4.2 0 0 0-6 0l-2.2 2.2a4.2 4.2 0 0 0 6 6l1.2-1.2"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5l5 5 10-11"/></svg>'
  };

  const FILTERS = [
    { key: 'all', label: '전체' },
    { key: 'todo', label: '해볼 것' },
    { key: 'done', label: '해본 것' }
  ];

  let host = null;
  let filter = 'all';

  /* ---------- 목록 ---------- */
  function all() {
    const list = Store.all('recipe').slice();
    list.sort(function (a, b) {
      const sa = a.status === 'done' ? 1 : 0;
      const sb = b.status === 'done' ? 1 : 0;
      if (sa !== sb) return sa - sb;   // ‘해볼 것’을 먼저
      return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
    });
    return list;
  }

  function shown(list) {
    if (filter === 'todo') return list.filter(function (r) { return r.status !== 'done'; });
    if (filter === 'done') return list.filter(function (r) { return r.status === 'done'; });
    return list;
  }

  function statusOf(r) { return r && r.status === 'done' ? 'done' : 'todo'; }
  function statusLabel(r) { return statusOf(r) === 'done' ? '해본 것' : '해볼 것'; }

  /* ---------- 링크 ---------- */
  // http(s) 주소만 링크로 엽니다(‘javascript:’ 같은 값은 글자로만 보여 줍니다).
  function normUrl(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(s)) return 'https://' + s;
    return s;
  }
  function isOpenable(url) { return /^https?:\/\//i.test(String(url || '')); }
  function hostOf(url) {
    try { return String(new URL(url).hostname).replace(/^www\./, ''); } catch (e) { return ''; }
  }

  /* ---------- 사진 (IndexedDB 사진 보관함) ---------- */
  // 카드·꿈·일기와 같은 방식: 사진 자체가 아니라 참조('idb:<id>')만 남깁니다.
  function photoList(r) {
    const list = Array.isArray(r && r.photos) ? r.photos : [];
    return list.filter(function (v) { return typeof v === 'string' && v; });
  }

  function imgMarkup(src, attrs) {
    const extra = attrs || '';
    const s = String(src || '');
    if (window.MediaStore && MediaStore.isRef && MediaStore.isRef(s)) {
      return '<img data-media-ref="' + UI.esc(s) + '" alt="" ' + extra + '>';
    }
    return '<img src="' + UI.esc(s) + '" alt="" ' + extra + '>';
  }

  function hydratePhotos(root) {
    const box = root || host;
    if (!box || !window.MediaStore || !MediaStore.resolveSrc) return;
    box.querySelectorAll('img[data-media-ref]').forEach(function (img) {
      const ref = img.getAttribute('data-media-ref');
      if (!ref) return;
      img.removeAttribute('data-media-ref');
      MediaStore.resolveSrc(ref).then(function (url) {
        if (!url) {
          const t = img.closest('.rc-thumb') || img.closest('.ep-item') || img.closest('.rc-vph');
          if (t) t.classList.add('is-broken');
          return;
        }
        img.src = url;
      }).catch(function () {});
    });
  }

  async function saveFilesToMedia(files) {
    if (!window.MediaStore || !MediaStore.supported()) {
      throw new Error('이 브라우저에서는 사진을 저장할 수 없어요');
    }
    const refs = [];
    let failed = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const res = await MediaStore.compressImage(f, MediaStore.IMAGE_MAX || 1400, 0.82);
        const blob = res && res.blob ? res.blob : f;
        if (!blob || !blob.size) throw new Error('빈 파일');
        const id = Store.uid('media');
        await MediaStore.put(id, blob);
        refs.push(MediaStore.refOf(id));
      } catch (e) {
        failed++;
        console.warn('사진을 보관함에 넣지 못했습니다.', e);
      }
    }
    if (!refs.length) throw new Error(failed ? '사진을 저장하지 못했어요' : '사진이 없어요');
    return refs;
  }

  /* ---------- 레시피 한 장 ---------- */
  function rowHTML(r) {
    const photos = photoList(r);
    const done = statusOf(r) === 'done';
    const link = normUrl(r.link);
    const line = String(r.memo || '').trim() || String(r.ingredients || '').trim();
    const lineLabel = String(r.memo || '').trim() ? '' : '재료 ';

    const thumb = photos.length
      ? '<button type="button" class="rc-thumb" data-act="photo" aria-label="사진 크게 보기">' +
          imgMarkup(photos[0], 'loading="lazy"') +
          (photos.length > 1 ? '<span class="rc-n">' + photos.length + '</span>' : '') +
        '</button>'
      : '<button type="button" class="rc-thumb is-empty" data-act="view" aria-label="레시피 보기"><span class="rc-emo">🍳</span></button>';

    return '' +
      '<article class="rc" data-id="' + r.id + '">' +
        thumb +
        '<div class="rc-main">' +
          '<div class="rc-top">' +
            '<button type="button" class="rc-title" data-act="view">' + UI.esc(r.title || '이름 없는 레시피') + '</button>' +
            '<button type="button" class="rc-state ' + (done ? 'is-done' : 'is-todo') + '" data-act="toggle" ' +
              'aria-label="' + (done ? '해볼 것으로 바꾸기' : '해본 것으로 바꾸기') + '">' +
              (done ? ICON.check : '') + statusLabel(r) + '</button>' +
          '</div>' +
          (line ? '<p class="rc-sub">' + (lineLabel ? '<b>' + lineLabel + '</b>' : '') + UI.esc(line) + '</p>'
                : '<p class="rc-sub is-muted">재료나 후기를 적어 두면 여기에 보여요</p>') +
          '<div class="rc-actions">' +
            (link && isOpenable(link)
              ? '<a class="rc-link" href="' + UI.esc(link) + '" target="_blank" rel="noopener noreferrer">' + ICON.link + '<span>' + UI.esc(hostOf(link) || '링크') + '</span></a>'
              : (link ? '<span class="rc-link is-plain">' + ICON.link + '<span>' + UI.esc(link) + '</span></span>' : '')) +
            '<button type="button" class="rc-mini" data-act="edit">수정</button>' +
          '</div>' +
        '</div>' +
      '</article>';
  }

  function render() {
    if (!host) return;
    const list = all();
    const todo = list.filter(function (r) { return statusOf(r) !== 'done'; }).length;
    const done = list.length - todo;
    const countOf = { all: list.length, todo: todo, done: done };
    const view = shown(list);

    host.innerHTML = '' +
      '<div class="rc-filters" role="group" aria-label="레시피 보기">' +
        FILTERS.map(function (f) {
          return '<button type="button" class="rc-chip' + (filter === f.key ? ' is-on' : '') + '" data-filter="' + f.key + '" ' +
            'aria-pressed="' + (filter === f.key) + '">' + f.label + '<b>' + countOf[f.key] + '</b></button>';
        }).join('') +
      '</div>' +
      (view.length
        ? '<div class="rc-list" id="rc-list">' + view.map(rowHTML).join('') + '</div>'
        : (list.length
          ? '<div class="empty"><span class="emo">🍳</span>‘' + (filter === 'done' ? '해본 것' : '해볼 것') + '’에 담긴 레시피가 없어요.</div>'
          : '<div class="empty"><span class="emo">🍳</span>아직 담아 둔 레시피가 없어요.<br>아래 <b>＋ 레시피</b>로 해볼 요리를 담아 보세요.' +
            '<br><button type="button" class="mini-btn terra" id="rc-find-lost" style="margin-top:14px">🔍 사라진 레시피 사진 찾기</button>' +
            '<br><span style="display:block;margin-top:6px;font-size:11.5px;opacity:.85">레시피가 사라졌다면, 사진 보관함에 남은 사진으로 되살릴 수 있어요</span></div>')) +
      '<p class="rc-hint">캡처 사진을 누르면 크게 보고, 링크를 누르면 원문이 새 탭에서 열려요.</p>';

    if (window.App && App.setSubtitle) {
      App.setSubtitle(list.length
        ? '레시피 ' + list.length + '개 · 해볼 것 ' + todo + (done ? ' · 해본 것 ' + done : '')
        : '해본 요리·해볼 요리를 사진과 링크로');
    }
    if (window.App && App.showFab) App.showFab({ label: '레시피', onClick: function () { openEditor(null, { status: filter === 'done' ? 'done' : 'todo' }); } });

    hydratePhotos(host);
    bind();
  }

  function bind() {
    const lostBtn = host.querySelector('#rc-find-lost');
    if (lostBtn) lostBtn.addEventListener('click', function () { findLostPhotos(); });

    host.querySelectorAll('[data-filter]').forEach(function (b) {
      b.addEventListener('click', function () {
        filter = b.dataset.filter;
        render();
      });
    });

    const listEl = host.querySelector('#rc-list');
    if (!listEl) return;

    listEl.addEventListener('click', function (e) {
      const card = e.target.closest('.rc');
      if (!card) return;
      const r = Store.find('recipe', card.dataset.id);
      if (!r) return;
      const link = e.target.closest('.rc-link');
      if (link) return;                     // 링크는 그대로 새 탭에서 열립니다
      const btn = e.target.closest('[data-act]');
      if (!btn) { openView(r); return; }
      const act = btn.dataset.act;
      if (act === 'view') openView(r);
      else if (act === 'edit') openEditor(r);
      else if (act === 'toggle') toggleStatus(r);
      else if (act === 'photo') openLightbox(photoList(r), 0, r.title || '');
    });
  }

  function toggleStatus(r) {
    const done = statusOf(r) === 'done';
    Store.update('recipe', r.id, { status: done ? 'todo' : 'done' });
    render();
    UI.toast(done ? '해볼 것으로 옮겼어요' : '해본 것으로 표시했어요 🍳');
  }

  /* ---------- 상세 보기 ---------- */
  function openView(r) {
    const photos = photoList(r);
    const link = normUrl(r.link);
    const done = statusOf(r) === 'done';

    const thumbs = photos.map(function (src, i) {
      return '<button type="button" class="rc-vph" data-photo="' + i + '" aria-label="사진 ' + (i + 1) + ' 크게 보기">' +
        imgMarkup(src, 'loading="lazy"') + '</button>';
    }).join('');

    const body = '' +
      '<div class="rc-view">' +
        (photos.length
          ? '<div class="rc-vphotos">' + thumbs + '</div>'
          : '<div class="rc-vempty">아직 캡처 사진이 없어요</div>') +
        '<div class="rc-vrow">' +
          '<span class="rc-state ' + (done ? 'is-done' : 'is-todo') + '">' + (done ? ICON.check : '') + statusLabel(r) + '</span>' +
          (isOpenable(link)
            ? '<a class="rc-vlink" href="' + UI.esc(link) + '" target="_blank" rel="noopener noreferrer">' + ICON.link + ' 링크 열기</a>'
            : '<span class="rc-vlink is-plain">' + ICON.link + ' ' + (link ? UI.esc(link) : '링크 없음') + '</span>') +
        '</div>' +
        (isOpenable(link) ? '<p class="rc-vurl">' + UI.esc(link) + '</p>' : '') +
        (String(r.ingredients || '').trim()
          ? '<div class="rc-block"><h4>재료</h4><p>' + UI.esc(r.ingredients).replace(/\n/g, '<br>') + '</p></div>' : '') +
        (String(r.memo || '').trim()
          ? '<div class="rc-block"><h4>메모 · 후기</h4><p>' + UI.esc(r.memo).replace(/\n/g, '<br>') + '</p></div>' : '') +
        '<p class="rc-vdate">' + (r.updatedAt ? UI.relTime(r.updatedAt) + '에 고침' : '') + '</p>' +
      '</div>';

    const sheet = UI.openSheet({
      title: r.title || '레시피',
      body: body,
      buttons: [
        { label: done ? '해볼 것으로' : '해봤어요', kind: 'primary', onClick: function () {
            Store.update('recipe', r.id, { status: done ? 'todo' : 'done' });
            render();
            UI.toast(done ? '해볼 것으로 옮겼어요' : '해본 것으로 표시했어요 🍳');
          } },
        { label: '수정', kind: 'ghost', onClick: function () { openEditor(r); return false; } },
        { label: '닫기', kind: 'ghost' }
      ],
      onMount: function (form, root) {
        root.querySelectorAll('[data-photo]').forEach(function (b) {
          b.addEventListener('click', function () { openLightbox(photos, Number(b.dataset.photo), r.title || ''); });
        });
        hydratePhotos(root);
      }
    });
    return sheet;
  }

  /* ---------- 라이트박스 ---------- */
  function openLightbox(photos, start, title) {
    if (!photos.length) return;
    let idx = Math.max(0, Math.min(photos.length - 1, start || 0));
    let paintSeq = 0;

    const box = document.createElement('div');
    box.className = 'lb';
    box.innerHTML = '' +
      '<div class="lb-top">' +
        '<span class="lb-count"></span>' +
        '<button type="button" class="lb-close" aria-label="닫기">' + ICON.close + '</button>' +
      '</div>' +
      '<div class="lb-stage"><img alt="' + UI.esc(title) + ' 사진"></div>' +
      '<div class="lb-bar">' +
        '<button type="button" class="lb-prev" aria-label="이전 사진">◀</button>' +
        '<span class="lb-title">' + UI.esc(title) + '</span>' +
        '<button type="button" class="lb-next" aria-label="다음 사진">▶</button>' +
      '</div>';
    document.body.appendChild(box);
    document.documentElement.classList.add('lb-open');

    const img = box.querySelector('img');
    const count = box.querySelector('.lb-count');

    function paint() {
      const seq = ++paintSeq;
      count.textContent = (idx + 1) + ' / ' + photos.length;
      box.querySelector('.lb-prev').disabled = idx === 0;
      box.querySelector('.lb-next').disabled = idx >= photos.length - 1;
      img.classList.add('is-loading');
      MediaStore.resolveSrc(photos[idx]).then(function (url) {
        if (seq !== paintSeq) return;
        img.classList.remove('is-loading');
        if (!url) { img.removeAttribute('src'); return; }
        img.src = url;
      }).catch(function () { img.classList.remove('is-loading'); });
      [idx + 1, idx - 1].forEach(function (n) {
        if (n >= 0 && n < photos.length) MediaStore.resolveSrc(photos[n]).catch(function () {});
      });
    }

    function close() {
      box.remove();
      document.documentElement.classList.remove('lb-open');
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowLeft' && idx > 0) { idx--; paint(); }
      if (e.key === 'ArrowRight' && idx < photos.length - 1) { idx++; paint(); }
    }

    box.querySelector('.lb-close').addEventListener('click', close);
    box.querySelector('.lb-prev').addEventListener('click', function () { if (idx > 0) { idx--; paint(); } });
    box.querySelector('.lb-next').addEventListener('click', function () { if (idx < photos.length - 1) { idx++; paint(); } });
    box.addEventListener('click', function (e) {
      if (e.target === box || e.target.classList.contains('lb-stage')) close();
    });

    let sx = 0;
    box.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; }, { passive: true });
    box.addEventListener('touchend', function (e) {
      const t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - sx;
      if (Math.abs(dx) < 50) return;
      if (dx < 0 && idx < photos.length - 1) { idx++; paint(); }
      if (dx > 0 && idx > 0) { idx--; paint(); }
    });

    document.addEventListener('keydown', onKey);
    paint();
  }

  /* ---------- 사라진 레시피 사진 찾기(복구) ---------- */
  function pad2(n) { return String(n).padStart(2, '0'); }

  function stampOf(ms) {
    const d = new Date(ms);
    return pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  // 10초 안에 들어간(찍은) 사진끼리 같은 레시피로 묶습니다.
  const GROUP_GAP = 10 * 1000;

  function groupPhotos(images) {
    const groups = [];
    images.forEach(function (row) {
      if (!row.at) { groups.push({ at: 0, ids: [row.id] }); return; }
      const last = groups.length ? groups[groups.length - 1] : null;
      if (last && last.at && row.at - last.at <= GROUP_GAP) {
        last.ids.push(row.id);
        last.at = row.at;
      } else {
        groups.push({ at: row.at, ids: [row.id] });
      }
    });
    return groups;
  }

  /**
   * 사진 보관함(IndexedDB)에 남아 있지만 어느 기록도 쓰지 않는 사진을 찾아
   * 레시피로 되살립니다. (레시피가 통째로 지워졌을 때 사진만 남아 있는 경우)
   */
  function findLostPhotos(opts) {
    const o = opts || {};
    if (!window.MediaStore || !MediaStore.supported()) {
      UI.toast('이 브라우저에서는 사진 보관함을 쓸 수 없어요');
      return;
    }
    UI.toast('사진 보관함을 살펴보는 중…', 1600);

    Store.findOrphanMedia().then(function (res) {
      if (!res || !res.supported) { UI.toast('사진 보관함을 열지 못했어요'); return; }

      if (!res.images.length) {
        UI.openDialog({
          title: '사라진 레시피 사진 찾기',
          html: '아쉽게도 사진 보관함에 남아 있는 미연결 사진이 없어요.' +
            (res.videos.length ? '<br><br>일기 동영상 <b>' + res.videos.length + '</b>개는 그대로 있어요.' : ''),
          buttons: [{ label: '닫기', kind: 'ghost' }]
        });
        return;
      }

      const groups = groupPhotos(res.images);
      const first = res.images[0] && res.images[0].at;
      const last = res.images[res.images.length - 1] && res.images[res.images.length - 1].at;
      const range = (first && last) ? stampOf(first) + ' ~ ' + stampOf(last) : '';

      UI.openDialog({
        title: '사라진 레시피 사진을 찾았어요',
        html: '어느 기록도 쓰지 않는 사진 <b>' + res.images.length + '장</b>이 사진 보관함에 남아 있어요.<br>' +
          '10초 안에 들어간 사진끼리 묶어 <b>' + groups.length + '개</b>의 레시피로 되살릴 수 있어요.' +
          (range ? '<br><span class="tiny">' + range + ' 사이 사진</span>' : '') +
          (res.videos.length ? '<br><span class="tiny">일기 동영상 ' + res.videos.length + '개는 건드리지 않아요.</span>' : '') +
          '<br><br>사진은 그대로 두고 레시피에 다시 연결만 해요.',
        buttons: [
          { label: '취소', kind: 'ghost' },
          { label: '레시피로 복구하기', kind: 'primary', onClick: function () { restoreLostPhotos(groups, res.images.length); } }
        ]
      });
    }).catch(function (e) {
      console.warn('사진 보관함을 살펴보지 못했습니다.', e);
      UI.toast('사진 보관함을 살펴보지 못했어요');
    });
  }

  function restoreLostPhotos(groups, totalPhotos) {
    const used = new Set(Store.all('recipe').map(function (r) { return String(r.title || ''); }));
    let made = 0;

    groups.forEach(function (g) {
      const base = g.at ? '복구된 레시피 (' + stampOf(g.at) + ')' : '복구된 레시피 (날짜 모름)';
      let title = base;
      let n = 2;
      while (used.has(title)) { title = base + ' ' + n; n += 1; }
      used.add(title);

      const row = Store.add('recipe', {
        title: title,
        status: 'todo',
        link: '',
        ingredients: '',
        memo: '사진 보관함에서 복구됨',
        photos: g.ids.map(function (id) { return MediaStore.refOf(id); })
      });
      if (row) made += 1;
    });

    if (window.App && App.go) App.go('recipe');
    else render();
    UI.toast(made + '개의 레시피로 사진 ' + totalPhotos + '장을 되살렸어요 🍳', 4200);
  }

  /* ---------- 레시피 담기·고치기 ---------- */
  function openEditor(r, preset) {
    const isNew = !r;
    preset = preset || {};
    let status = isNew ? (preset.status === 'done' ? 'done' : 'todo') : statusOf(r);
    const originalRefs = isNew ? [] : photoList(r).slice();
    let photoItems = originalRefs.map(function (ref) { return { ref: ref }; });
    const pendingUrls = [];

    const body = '' +
      '<div class="field"><label>요리 이름</label>' +
        '<input class="input" id="rc-title" maxlength="60" placeholder="예: 김치찌개, 마늘버터 새우" value="' + UI.esc(isNew ? '' : (r.title || '')) + '">' +
      '</div>' +
      '<div class="field"><span class="field-label">상태</span>' +
        '<div class="rc-seg" id="rc-status">' +
          '<button type="button" data-status="todo" class="' + (status === 'todo' ? 'is-on' : '') + '">해볼 것</button>' +
          '<button type="button" data-status="done" class="' + (status === 'done' ? 'is-on' : '') + '">해본 것</button>' +
        '</div>' +
      '</div>' +
      '<div class="field"><label>참고 링크 (선택)</label>' +
        '<input class="input" id="rc-link" type="url" inputmode="url" maxlength="500" placeholder="https://…" value="' + UI.esc(isNew ? '' : (r.link || '')) + '">' +
        '<div class="helper">인스타·유튜브·블로그 주소를 붙여 넣으면 카드에서 바로 열 수 있어요.</div>' +
      '</div>' +
      '<div class="field"><label>재료 (선택)</label>' +
        '<textarea class="input" id="rc-ing" rows="3" maxlength="800" placeholder="예: 김치 1/4포기, 돼지고기 300g, 두부 1/2모">' + UI.esc(isNew ? '' : (r.ingredients || '')) + '</textarea>' +
      '</div>' +
      '<div class="field"><label>메모 · 후기 (선택)</label>' +
        '<textarea class="input" id="rc-memo" rows="3" maxlength="1200" placeholder="예: 2026-12-05 해봄. 국물이 조금 짜서 다음엔 김치를 헹궜다">' + UI.esc(isNew ? '' : (r.memo || '')) + '</textarea>' +
      '</div>' +
      '<div class="field"><span class="field-label" id="rc-photo-label">캡처 사진 (' + photoItems.length + '장)</span>' +
        '<div class="edit-photos" id="rc-photos"></div>' +
        '<button type="button" class="mini-btn terra" id="rc-add-photos">📷 사진 여러 장 넣기</button>' +
        '<input type="file" id="rc-photo-input" accept="image/*" multiple hidden>' +
        '<div class="helper">사진은 줄여서 이 폰의 사진 보관함에만 저장해요. JSON 백업 파일에는 글만 담기고 사진은 담기지 않아요.</div>' +
      '</div>';

    const buttons = [
      { label: isNew ? '담기' : '저장', kind: 'primary', submit: true, onClick: function (form, close) {
          const title = form.querySelector('#rc-title').value.trim();
          if (!title) { form.querySelector('#rc-title').focus(); UI.toast('요리 이름을 적어 주세요'); return false; }
          const row = {
            title: title,
            status: status,
            link: normUrl(form.querySelector('#rc-link').value),
            ingredients: form.querySelector('#rc-ing').value.trim(),
            memo: form.querySelector('#rc-memo').value.trim()
          };
          commit(row, close);
          return false;   // 사진 저장이 끝난 뒤 시트를 직접 닫습니다
        } },
      { label: '취소', kind: 'ghost' }
    ];

    async function commit(row, close) {
      const pending = photoItems.filter(function (p) { return p.blob && !p.ref; });
      try {
        for (let i = 0; i < pending.length; i++) {
          const p = pending[i];
          if (!p.ref) {
            await MediaStore.put(p.id, p.blob);
            p.ref = MediaStore.refOf(p.id);
          }
        }
      } catch (e) {
        console.warn('사진을 보관함에 넣지 못했습니다.', e);
        const made = pending.map(function (p) { return p.ref; }).filter(Boolean);
        if (made.length) {
          Store.pruneMedia(made.map(MediaStore.idOfRef));
          pending.forEach(function (p) { p.ref = ''; });
        }
        UI.toast('사진을 저장하지 못했어요 · 저장 공간을 확인해 주세요', 4200);
        return;
      }

      row.photos = photoItems.map(function (p) { return p.ref; }).filter(Boolean);
      if (isNew) Store.add('recipe', row);
      else Store.update('recipe', r.id, row);
      const ok = Store.lastSaveOk();

      // 더 이상 쓰지 않는 사진은 보관함에서 정리합니다.
      const removed = originalRefs.filter(function (ref) { return row.photos.indexOf(ref) < 0; });
      if (ok && removed.length) Store.pruneMedia(removed.map(MediaStore.idOfRef));

      pendingUrls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) {} });
      pendingUrls.length = 0;
      close();
      render();
      UI.toast(ok
        ? (isNew ? '레시피를 담았어요' : '저장했어요')
        : '저장하지 못했어요 · 저장 공간을 확인해 주세요',
        ok ? 2200 : 5200);
    }

    if (!isNew) {
      buttons.splice(1, 0, { label: '삭제', kind: 'danger', keepOpen: true, onClick: function (form, closeSheet) {
        closeSheet();
        UI.confirmDialog({
          title: '이 레시피를 지울까요?',
          message: '“' + (r.title || '레시피') + '” 글과 캡처 사진이 함께 사라져요.',
          confirmLabel: '삭제',
          danger: true,
          onConfirm: function () {
            Store.remove('recipe', r.id);
            Store.pruneMedia(photoList(r).map(MediaStore.idOfRef));
            render();
            UI.toast('지웠어요');
          }
        });
      } });
    }

    UI.openSheet({
      title: isNew ? '레시피 담기' : '레시피 고치기',
      body: body,
      buttons: buttons,
      noFocus: !isNew,
      onMount: function (form) {
        const seg = form.querySelector('#rc-status');
        seg.querySelectorAll('[data-status]').forEach(function (b) {
          b.addEventListener('click', function () {
            status = b.dataset.status === 'done' ? 'done' : 'todo';
            seg.querySelectorAll('[data-status]').forEach(function (x) {
              x.classList.toggle('is-on', x.dataset.status === status);
            });
          });
        });

        const photoBox = form.querySelector('#rc-photos');
        const fileInput = form.querySelector('#rc-photo-input');

        function paintPhotos() {
          if (!photoItems.length) {
            photoBox.innerHTML = '<div class="ep-empty">아직 사진이 없어요</div>';
          } else {
            photoBox.innerHTML = photoItems.map(function (p, i) {
              const src = p.url || p.ref || '';
              return '<div class="ep-item">' + imgMarkup(src, '') +
                '<button type="button" class="ep-del" data-del="' + i + '" aria-label="사진 빼기">✕</button></div>';
            }).join('');
            hydratePhotos(photoBox);
          }
          photoBox.querySelectorAll('[data-del]').forEach(function (b) {
            b.addEventListener('click', function () {
              const i = Number(b.dataset.del);
              const gone = photoItems.splice(i, 1)[0];
              if (gone && gone.url) {
                const at = pendingUrls.indexOf(gone.url);
                if (at >= 0) pendingUrls.splice(at, 1);
                try { URL.revokeObjectURL(gone.url); } catch (e) {}
              }
              paintPhotos();
            });
          });
          const add = form.querySelector('#rc-add-photos');
          if (add) add.textContent = '📷 사진 ' + (photoItems.length ? '더 ' : '') + '넣기 (' + photoItems.length + '장)';
          const label = form.querySelector('#rc-photo-label');
          if (label) label.textContent = '캡처 사진 (' + photoItems.length + '장)';
        }
        paintPhotos();

        form.querySelector('#rc-add-photos').addEventListener('click', function () {
          if (!window.MediaStore || !MediaStore.supported()) {
            UI.toast('이 브라우저에서는 사진을 넣을 수 없어요');
            return;
          }
          fileInput.click();
        });
        fileInput.addEventListener('change', async function () {
          const files = Array.prototype.slice.call(fileInput.files || []);
          fileInput.value = '';
          if (!files.length) return;
          if (!window.MediaStore || !MediaStore.supported()) {
            UI.toast('이 브라우저에서는 사진을 넣을 수 없어요');
            return;
          }
          const add = form.querySelector('#rc-add-photos');
          if (add) add.textContent = '사진 줄이는 중…';
          let failed = 0;
          for (let i = 0; i < files.length; i++) {
            try {
              const res = await MediaStore.compressImage(files[i], MediaStore.IMAGE_MAX || 1400, 0.82);
              const blob = res && res.blob ? res.blob : files[i];
              if (!blob || !blob.size) throw new Error('빈 파일');
              const url = URL.createObjectURL(blob);
              pendingUrls.push(url);
              photoItems.push({ id: Store.uid('media'), blob: blob, url: url });
            } catch (e) {
              failed++;
              console.warn('사진을 넣지 못했습니다.', e);
            }
          }
          paintPhotos();
          if (failed && failed === files.length) UI.toast('사진을 넣지 못했어요');
          else if (failed) UI.toast(failed + '장은 넣지 못했어요');
          else UI.toast(files.length + '장을 넣었어요');
        });
      }
    });
  }

  T.recipe = {
    id: 'recipe',
    label: '레시피',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10.2" cy="13.4" r="6.2"/><path d="M16.4 13.4h4.6"/><path d="M8 4.4c0-.9.6-1.3.6-2M11.6 4.4c0-.9.6-1.3.6-2"/></svg>',
    title: '레시피',
    render: function (root) {
      host = root;
      render();
    },
    findLostPhotos: findLostPhotos
  };
})();
