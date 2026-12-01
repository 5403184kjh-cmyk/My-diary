/* =========================================================
   tabs/dream.js — 꿈 (비전보드)
   사진 + 제목 + 다짐 글 + 목표 시기를 카드로 모아 매일 봅니다.
   ========================================================= */
(function () {
  'use strict';
  const T = (window.Tabs = window.Tabs || {});

  const ICON = {
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>'
  };

  let host = null;

  /* ---------- 사진 (IndexedDB 사진 보관함) ---------- */
  // 꿈에는 사진 자체가 아니라 가벼운 참조('idb:<id>')만 남깁니다.
  // 예전 버전에서 저장한 'data:image/…' 사진도 그대로 보입니다.
  function isRef(v) {
    return !!(window.MediaStore && MediaStore.isRef && MediaStore.isRef(v));
  }

  function photoTag(src, attrs, alt) {
    const extra = attrs || '';
    const s = String(src || '');
    if (isRef(s)) return '<img data-media-ref="' + UI.esc(s) + '" alt="' + UI.esc(alt || '') + '" ' + extra + '>';
    return '<img src="' + UI.esc(s) + '" alt="' + UI.esc(alt || '') + '" ' + extra + '>';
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
          const p = img.closest('.hero-media') || img.closest('.dc-media');
          if (p) p.classList.add('is-broken');
          return;
        }
        img.src = url;
      }).catch(function () {});
    });
  }

  function dreams() {
    return Store.all('dream').slice().sort(function (a, b) {
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
  }

  function dayOfYear() {
    const d = new Date();
    const start = new Date(d.getFullYear(), 0, 0);
    return Math.floor((d - start) / 86400000);
  }

  function todaysDream(list) {
    if (!list.length) return null;
    return list[dayOfYear() % list.length];
  }

  function heroHTML(d) {
    if (!d) return '';
    const hasPhoto = !!d.photo;
    return '' +
      '<button type="button" class="dream-hero" data-id="' + d.id + '">' +
        '<div class="hero-media ' + (hasPhoto ? '' : 'no-photo') + '">' +
          (hasPhoto ? photoTag(d.photo) : '<span class="hero-emoji">✨</span>') +
        '</div>' +
        '<div class="hero-cap">' +
          '<span class="hero-badge">오늘의 꿈 · ' + UI.koDate(UI.todayISO()) + '</span>' +
          '<h2>' + UI.esc(d.title || '나의 꿈') + '</h2>' +
          (d.text ? '<p>' + UI.esc(d.text) + '</p>' : '') +
          (d.target ? '<span class="hero-target">' + UI.esc(d.target) + '</span>' : '') +
        '</div>' +
      '</button>';
  }

  function cardHTML(d) {
    const hasPhoto = !!d.photo;
    return '' +
      '<button type="button" class="dream-card" data-id="' + d.id + '">' +
        '<div class="dc-media ' + (hasPhoto ? '' : 'no-photo') + '">' +
          (hasPhoto ? photoTag(d.photo, 'loading="lazy"') : '<span>✨</span>') +
        '</div>' +
        '<div class="dc-cap">' +
          '<span class="dc-title">' + UI.esc(d.title || '나의 꿈') + '</span>' +
          (d.target ? '<span class="dc-target">' + UI.esc(d.target) + '</span>' : '<span class="dc-target muted">꿈</span>') +
        '</div>' +
      '</button>';
  }

  function render() {
    if (!host) return;
    const list = dreams();
    const today = todaysDream(list);
    const rest = list;

    host.innerHTML = '' +
      (list.length
        ? '<div class="sec-head"><h2>오늘의 꿈</h2><span class="sub">매일 한 장씩</span></div>' +
          heroHTML(today) +
          '<div class="sec-head"><h2>모아 둔 꿈 ' + list.length + '개</h2>' +
            '<button type="button" class="mini-btn terra" id="dream-add">＋ 꿈 적기</button></div>' +
          '<div class="dream-grid">' + rest.map(cardHTML).join('') + '</div>'
        : '<div class="empty" style="padding-top:56px"><span class="emo">✨</span>' +
          '아직 적어 둔 꿈이 없어요.<br>사진 한 장과 짧은 글로<br>매일 보고 싶은 꿈을 남겨 보세요.</div>');

    if (window.App && App.setSubtitle) {
      App.setSubtitle(list.length ? '오늘의 꿈 · 매일 한 장씩 바뀌어요' : '사진과 글로 꿈을 모아 두세요');
    }
    if (window.App && App.hideFab) App.hideFab();

    hydratePhotos(host);
    bind();
  }

  function bind() {
    host.querySelectorAll('[data-id]').forEach(function (b) {
      b.addEventListener('click', function () {
        const item = Store.find('dream', b.dataset.id);
        if (item) openEditor(item);
      });
    });
    const add = host.querySelector('#dream-add');
    if (add) add.addEventListener('click', function () { openEditor(null); });
  }

  function openEditor(item) {
    const isNew = !item;
    // 이미 저장된 사진은 { ref }, 아직 저장 전인 새 사진은 { id, blob, url }
    let photoItem = !isNew && item.photo ? { ref: String(item.photo) } : null;
    const originalRef = photoItem ? photoItem.ref : '';

    const body = '' +
      '<div class="field">' +
        '<span class="field-label">사진</span>' +
        '<div class="photo-box ' + (photoItem ? 'has-photo' : '') + '" id="photo-box">' +
          '<img id="photo-img" alt="">' +
          '<div class="photo-empty" id="photo-empty" ' + (photoItem ? 'style="display:none"' : '') + '>📷<span>사진 고르기</span></div>' +
          '<button type="button" class="photo-del" id="photo-del" ' + (photoItem ? '' : 'hidden') + '>✕</button>' +
        '</div>' +
        '<input type="file" id="photo-input" accept="image/*" style="display:none">' +
        '<div class="helper" id="photo-help">사진은 줄여서 이 폰의 사진 보관함에만 저장해요. JSON 백업 파일에는 글만 담겨요.</div>' +
      '</div>' +
      '<div class="field"><label>꿈 제목</label>' +
        '<input class="input" id="dream-title" type="text" maxlength="40" placeholder="예: 가족과 바다 여행" value="' + UI.esc(isNew ? '' : (item.title || '')) + '">' +
      '</div>' +
      '<div class="field"><label>다짐 · 글</label>' +
        '<textarea class="input" id="dream-text" rows="4" maxlength="600" placeholder="이루고 싶은 마음, 그날의 나에게 하고 싶은 말">' + UI.esc(isNew ? '' : (item.text || '')) + '</textarea>' +
      '</div>' +
      '<div class="field"><label>목표 시기 (선택)</label>' +
        '<input class="input" id="dream-target" type="text" maxlength="20" placeholder="예: 2027년 봄 / 매일" value="' + UI.esc(isNew ? '' : (item.target || '')) + '">' +
      '</div>';

    const buttons = [
      { label: isNew ? '추가' : '저장', kind: 'primary', submit: true, onClick: function (form, close) {
          const title = form.querySelector('#dream-title').value.trim();
          const text = form.querySelector('#dream-text').value.trim();
          const target = form.querySelector('#dream-target').value.trim();
          if (!title) {
            const input = form.querySelector('#dream-title');
            input.focus();
            UI.toast('꿈 제목을 적어 주세요');
            return false;
          }
          saveDream({ title: title, text: text, target: target }, close);
          return false;   // 사진 저장이 끝난 뒤 시트를 직접 닫습니다
        } },
      { label: '취소', kind: 'ghost' }
    ];

    // 새 사진을 보관함(IndexedDB)에 넣은 뒤 꿈 카드를 저장합니다.
    async function saveDream(fields, close) {
      let ref = photoItem ? (photoItem.ref || '') : '';
      if (photoItem && photoItem.blob && !ref) {
        try {
          await MediaStore.put(photoItem.id, photoItem.blob);
          ref = MediaStore.refOf(photoItem.id);
          photoItem.ref = ref;
        } catch (e) {
          console.warn('사진을 보관함에 넣지 못했습니다.', e);
          UI.toast('사진을 저장하지 못했어요 · 저장 공간을 확인해 주세요', 4200);
          return;
        }
      }

      const row = Object.assign({}, fields, { photo: ref });
      if (isNew) Store.add('dream', row);
      else Store.update('dream', item.id, row);
      const ok = Store.lastSaveOk();

      // 사진을 바꾸거나 뺐을 때는 예전 사진을 보관함에서 정리합니다.
      if (ok && originalRef && originalRef !== ref) {
        Store.pruneMedia([MediaStore.idOfRef(originalRef)]);
      }
      if (photoItem && photoItem.url) {
        try { URL.revokeObjectURL(photoItem.url); } catch (e) {}
      }

      close();
      render();
      UI.toast(ok
        ? (isNew ? '꿈을 남겼어요' : '저장했어요')
        : '고친 내용을 저장하지 못했어요 · 저장 공간을 확인해 주세요',
        ok ? 2200 : 5200);
      if (ok && Store.storageBytes() > 4.5 * 1024 * 1024) {
        setTimeout(function () {
          UI.toast('저장 공간이 거의 찼어요. 사진을 줄이거나 백업 후 정리해 주세요.', 4200);
        }, 2300);
      }
    }
    if (!isNew) {
      buttons.splice(1, 0, { label: '삭제', kind: 'danger', keepOpen: true, onClick: function (form, closeSheet) {
        closeSheet();
        UI.confirmDialog({
          title: '이 꿈을 지울까요?',
          message: '“' + (item.title || '나의 꿈') + '” 카드를 지웁니다. 되돌릴 수 없어요.',
          confirmLabel: '삭제',
          danger: true,
          onConfirm: function () {
            Store.remove('dream', item.id);
            Store.pruneMedia([MediaStore.idOfRef(originalRef)]);
            render();
            UI.toast('삭제했어요');
          }
        });
      } });
    }

    UI.openSheet({
      title: isNew ? '꿈 적기' : '꿈 고치기',
      subtitle: '사진은 한 장, 글로는 마음껏 적어 보세요',
      body: body,
      buttons: buttons,
      noFocus: !isNew,
      onMount: function (form) {
        const box = form.querySelector('#photo-box');
        const input = form.querySelector('#photo-input');
        const img = form.querySelector('#photo-img');
        const empty = form.querySelector('#photo-empty');
        const del = form.querySelector('#photo-del');
        const help = form.querySelector('#photo-help');

        function paint() {
          img.removeAttribute('data-media-ref');
          if (photoItem) {
            img.style.display = '';
            if (photoItem.url) {
              img.src = photoItem.url;
            } else if (isRef(photoItem.ref)) {
              img.removeAttribute('src');
              img.setAttribute('data-media-ref', photoItem.ref);
              hydratePhotos(box);
            } else {
              img.src = photoItem.ref;
            }
            empty.style.display = 'none';
            del.hidden = false;
            box.classList.add('has-photo');
          } else {
            img.removeAttribute('src');
            img.style.display = 'none';
            empty.style.display = '';
            del.hidden = true;
            box.classList.remove('has-photo');
          }
        }
        paint();

        box.addEventListener('click', function (e) {
          if (e.target === del) return;
          if (!window.MediaStore || !MediaStore.supported()) {
            UI.toast('이 브라우저에서는 사진을 넣을 수 없어요');
            return;
          }
          input.click();
        });

        input.addEventListener('change', async function () {
          const file = input.files && input.files[0];
          input.value = '';
          if (!file) return;
          if (!window.MediaStore || !MediaStore.supported()) {
            UI.toast('이 브라우저에서는 사진을 넣을 수 없어요');
            return;
          }
          help.textContent = '사진을 줄이는 중…';
          try {
            const res = await MediaStore.compressImage(file, 1000, 0.72);
            const blob = res && res.blob ? res.blob : file;
            if (!blob || !blob.size) throw new Error('사진을 읽지 못했어요');
            if (photoItem && photoItem.url) { try { URL.revokeObjectURL(photoItem.url); } catch (e) {} }
            photoItem = { id: Store.uid('media'), blob: blob, url: URL.createObjectURL(blob) };
            paint();
            help.textContent = '사진을 넣었어요 (' + UI.fmtBytes(blob.size) + (res && res.width ? ' · ' + res.width + '×' + res.height : '') + ') · 저장을 눌러야 사진이 보관돼요';
          } catch (err) {
            help.textContent = '사진은 줄여서 이 폰의 사진 보관함에만 저장해요.';
            UI.toast(err && err.message ? err.message : '사진을 넣지 못했어요');
          }
        });

        del.addEventListener('click', function (e) {
          e.stopPropagation();
          if (photoItem && photoItem.url) {
            try { URL.revokeObjectURL(photoItem.url); } catch (e2) {}
          }
          photoItem = null;
          paint();
          help.textContent = '사진을 뺐어요. 다시 고르려면 위를 눌러 주세요.';
        });
      }
    });
  }

  T.dream = {
    id: 'dream',
    label: '꿈',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.4l1.85 4.95 4.95 1.85-4.95 1.85L12 17l-1.85-4.95L5.2 10.2l4.95-1.85z"/><path d="M18.4 15.4l.8 2.1 2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8z"/></svg>',
    title: '꿈',
    render: function (root) {
      host = root;
      render();
    }
  };
})();
