/* =========================================================
   store.js — 데이터 보관함
   localStorage 저장/불러오기, 백업(내보내기·가져오기), 샘플 데이터
   ========================================================= */
window.Store = (function () {
  'use strict';

  const KEY = 'myDiaryApp.v1';
  const PREV_KEY = 'myDiaryApp.v1.prev';              // 직전 상태 사본(되돌리기용)
  const BROKEN_KEY = 'myDiaryApp.v1.broken';          // 읽지 못한 원본 보관
  const BEFORE_KEY = 'myDiaryApp.v1.beforeRestore';   // 되돌리기 직전 상태 보관
  const VERSION = 3;
  const CACHE_VERSION = 26;                           // sw.js 의 CACHE 이름과 같게 맞춥니다
  const APP_VERSION = '1.9.0';

  // 컬렉션 정의: 이름 -> 데이터 키 / 표시 이름
  const COLLECTIONS = {
    schedule: { key: 'items', label: '일정' },
    finance: { key: 'items', label: '가계부' },
    memo: { key: 'items', label: '메모' },
    card: { key: 'items', label: '카드' },
    page: { key: 'items', label: '다이어리' },
    diary: { key: 'entries', label: '일기' },
    dream: { key: 'items', label: '꿈' },
    recipe: { key: 'items', label: '레시피' },
    links: { key: 'items', label: '바로가기' },
    recurring: { key: 'items', label: '고정 수입/지출' }
  };

  /* ---------- 카테고리 기본값 ---------- */
  // 일반 가계부 지출 19가지 (사용자가 「카테고리 관리」에서 고치거나 지울 수 있어요)
  const CAT_DEFAULTS = {
    general: {
      expense: [
        '🍽️ 식비', '🍽️ 외식', '🛍️ 생활용품', '🚊 교통비', '💡 공과금',
        '📱 통신비', '💸 저축,대출이자', '💵 보험료', '👕 의류비', '✈️ 여가,문화생활',
        '💄 미용·헤어', '👦 아들관련', '📚 교육,책구매', '💊 의료·건강', '🏃 운동',
        '🧾 기타', '🏦 이체 수수료', '📉 주식 손실', '💳 ?'
      ],
      income: ['급여', '용돈', '이자/배당', '중고거래', '환급', '부수입', '기타수입']
    },
    invest: {
      income: ['카드테크', '포인트&현금', '주식', '투자', '공모주', '이자/배당', '기타'],
      expense: ['수수료', '세금', '손실', '기타']
    }
  };

  // 테마 기본값 (테마는 settings 안에 함께 저장돼 백업에도 들어갑니다)
  const THEME_DEFAULT = { preset: 'terra', accent: '#C2461B', bg: '#FAF7F2' };

  function blank() {
    return {
      app: 'my-diary-app',
      version: VERSION,
      schedule: { items: [] },
      finance: { items: [] },
      memo: { items: [] },
      card: { items: [] },
      page: { items: [] },
      diary: { entries: [] },
      dream: { items: [] },
      recipe: { items: [] },
      links: { items: [] },
      recurring: { items: [] },
      settings: {
        seeded: false,
        createdAt: new Date().toISOString(),
        updatedAt: null,
        theme: Object.assign({}, THEME_DEFAULT),
        cats: { general: { expense: [], income: [] }, invest: { expense: [], income: [] } },
        // 일반 가계부 기간·예산: startDay 1~28 또는 'last'(말일), budget 은 한 기간 지출 예산
        finance: { startDay: 1, budget: 0 },
        // 일기 잠금: { enabled, hash, salt, webauthn: { id } | null, updatedAt }
        // (hash·salt·webauthn 은 일기와 꿈이 함께 쓰는 비밀번호·지문입니다)
        diaryLock: { enabled: false, hash: '', salt: '', webauthn: null, updatedAt: null },
        // 꿈 잠금: { enabled, updatedAt } — 일기와 같은 4자리 비밀번호로 꿈 탭을 잠급니다.
        dreamLock: { enabled: false, updatedAt: null }
      }
    };
  }

  let state = blank();
  const listeners = [];
  let lastSaveOk = true;          // 마지막 저장이 실제로 디스크에 들어갔는지
  let lastFailNoticeAt = 0;
  let lastSavedJSON = '';         // 마지막으로 저장에 성공한 글(직전 상태)
  let lastPrevAt = 0;
  let loadProblem = '';           // 불러오다 문제가 생겼을 때 안내할 말

  const PREV_EVERY_MS = 60 * 1000;        // 사본 갱신은 1분에 한 번(저장 부담 줄이기)
  const PREV_MAX_CHARS = 3500 * 1024;     // 너무 큰 자료는 사본을 만들지 않음(용량 보호)

  /* ---------- 내부 도우미 ---------- */
  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  /* 일반 가계부 기간 시작일·예산 (백업 파일에 없거나 이상한 값이면 기본값으로) */
  function cleanFinanceSettings(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    let day = r.startDay;
    if (day === 'last') {
      day = 'last';
    } else {
      day = Math.round(Number(day));
      if (!isFinite(day) || day < 1) day = 1;
      else if (day > 28) day = 'last';   // 29~31일은 말일 시작과 같게
    }
    const budget = Math.max(0, Math.round(Number(String(r.budget == null ? '' : r.budget).replace(/[^\d]/g, '')) || 0));
    return { startDay: day, budget: budget };
  }

  function iso(d) {
    const x = d || new Date();
    return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
  }

  function isoAdd(baseIso, days) {
    const p = String(baseIso).split('-').map(Number);
    const d = new Date(p[0], p[1] - 1, p[2]);
    d.setDate(d.getDate() + days);
    return iso(d);
  }

  function normalize(raw) {
    const out = blank();
    if (!raw || typeof raw !== 'object') return out;

    Object.keys(COLLECTIONS).forEach(function (name) {
      const k = COLLECTIONS[name].key;
      const src = raw[name];
      const arr = src && Object.prototype.toString.call(src[k]) === '[object Array]' ? src[k] : [];
      out[name][k] = arr
        .filter(function (x) { return x && typeof x === 'object' && x.id; })
        .map(function (x) { return Object.assign({}, x); });
    });

    /* 일기에 붙인 사진·동영상: 실제 파일(Blob)은 IndexedDB('myDiaryMedia')에 있고,
       여기에는 가벼운 정보(id·종류·이름·형식·크기)만 남깁니다. */
    out.diary.entries.forEach(function (row) {
      const list = Array.isArray(row.media) ? row.media : [];
      row.media = list.map(function (m) {
        if (!m || !m.id) return null;
        const size = Number(m.size);
        return {
          id: String(m.id),
          kind: m.kind === 'video' ? 'video' : 'image',
          name: typeof m.name === 'string' ? m.name.slice(0, 80) : '',
          mime: typeof m.mime === 'string' ? m.mime.slice(0, 60) : '',
          size: size > 0 ? Math.round(size) : 0
        };
      }).filter(function (m) { return !!m; });
    });

    if (raw.settings && typeof raw.settings === 'object') {
      Object.assign(out.settings, raw.settings);
    }
    out.settings.catList = cleanCatList(out.settings.catList);

    // 고정 수입/지출은 백업·가져오기 파일에서 와도 모양을 다져 둡니다.
    out.recurring.items = out.recurring.items.map(cleanRule);
    if (!out.settings.theme || typeof out.settings.theme !== 'object') {
      out.settings.theme = Object.assign({}, THEME_DEFAULT);
    }
    if (!out.settings.cats || typeof out.settings.cats !== 'object') {
      out.settings.cats = { general: { expense: [], income: [] }, invest: { expense: [], income: [] } };
    }
    out.settings.finance = cleanFinanceSettings(out.settings.finance);
    ['general', 'invest'].forEach(function (b) {
      if (!out.settings.cats[b]) out.settings.cats[b] = { expense: [], income: [] };
      ['expense', 'income'].forEach(function (t) {
        if (Object.prototype.toString.call(out.settings.cats[b][t]) !== '[object Array]') {
          out.settings.cats[b][t] = [];
        }
      });
    });

    // 일기 잠금 설정 (예전 백업 파일에는 없으므로 기본값을 채웁니다)
    const lock = out.settings.diaryLock;
    if (!lock || typeof lock !== 'object') {
      out.settings.diaryLock = { enabled: false, hash: '', salt: '', webauthn: null, updatedAt: null };
    } else {
      out.settings.diaryLock = {
        enabled: !!lock.enabled,
        hash: typeof lock.hash === 'string' ? lock.hash : '',
        salt: typeof lock.salt === 'string' ? lock.salt : '',
        webauthn: lock.webauthn && typeof lock.webauthn === 'object' ? Object.assign({}, lock.webauthn) : null,
        updatedAt: lock.updatedAt || null
      };
      // 잠금을 켰는데 비밀번호가 없으면 잠글 수 없으니 꺼 둡니다.
      if (out.settings.diaryLock.enabled && !out.settings.diaryLock.hash) {
        out.settings.diaryLock.enabled = false;
        out.settings.diaryLock.webauthn = null;
      }
    }

    // 꿈 잠금 — 일기와 같은 4자리 비밀번호를 함께 씁니다.
    const rawDreamLock = raw.settings && raw.settings.dreamLock;
    const pinOk = !!(out.settings.diaryLock.hash && out.settings.diaryLock.salt);
    if (rawDreamLock && typeof rawDreamLock === 'object') {
      out.settings.dreamLock = {
        enabled: !!rawDreamLock.enabled,
        updatedAt: rawDreamLock.updatedAt || null
      };
    } else {
      // 이 기능이 생기기 전 데이터: 일기 잠금을 쓰고 있었다면 꿈 탭도 같은 비밀번호로 잠급니다.
      // (한 번 정해지면 아래처럼 꿈 잠금 설정이 저장되므로, 사용자가 끄면 다시 켜지지 않습니다.)
      out.settings.dreamLock = {
        enabled: !!(out.settings.diaryLock.enabled && pinOk),
        updatedAt: null
      };
    }
    if (out.settings.dreamLock.enabled && !pinOk) out.settings.dreamLock.enabled = false;

    /* 미래 버전에서 새로 생긴 데이터(이 버전이 모르는 키)도 버리지 않고 그대로 살려 둡니다.
       구버전 화면이 잠깐 열려 저장해도 새 컬렉션이 통째로 사라지지 않도록 하는 방어입니다. */
    Object.keys(raw).forEach(function (k) {
      if (k === 'app' || k === 'version' || k === 'settings' || COLLECTIONS[k]) return;
      if (k.charAt(0) === '_') return;               // 내부 표시용 키는 옮기지 않습니다
      try { out[k] = JSON.parse(JSON.stringify(raw[k])); }
      catch (e) { out[k] = raw[k]; }
    });
    return out;
  }

  /* 예전 가계부(v1)의 '재테크' 구분을 두 장부 구조로 옮깁니다. */
  const OLD_INVEST_CAT = {
    '포인트': '포인트&현금', '배당': '이자/배당', '이자': '이자/배당', '펀드': '투자', '이벤트': '포인트&현금', '공모주': '공모주'
  };

  function migrate() {
    let changed = false;
    state.finance.items.forEach(function (it) {
      if (!it.book) {
        if (it.type === 'invest') {
          it.book = 'invest';
          it.type = 'income';
          if (it.category && OLD_INVEST_CAT[it.category]) it.category = OLD_INVEST_CAT[it.category];
        } else {
          it.book = 'general';
        }
        changed = true;
      }
      if (it.type !== 'income' && it.type !== 'expense') { it.type = 'expense'; changed = true; }
      if (it.book !== 'general' && it.book !== 'invest') { it.book = 'general'; changed = true; }
    });
    if (state.version !== VERSION) { state.version = VERSION; changed = true; }
    return changed;
  }

  function notify() {
    listeners.slice().forEach(function (fn) {
      try { fn(state); } catch (e) { console.warn(e); }
    });
  }

  /* ---------- 불러오기·저장 (원본 보호) ---------- */
  function safeGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function safeSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }
  function safeDel(key) {
    try { localStorage.removeItem(key); return true; } catch (e) { return false; }
  }

  /**
   * 직전 상태 사본을 따로 남겨 둡니다.
   * 용량이 모자라면 사본을 지우고 본 데이터(myDiaryApp.v1) 저장을 우선합니다.
   */
  function keepPrev(json) {
    if (!json || json.length > PREV_MAX_CHARS) { safeDel(PREV_KEY); return; }
    if (Date.now() - lastPrevAt < PREV_EVERY_MS) return;
    if (!safeSet(PREV_KEY, json)) safeDel(PREV_KEY);   // 자리가 없으면 사본은 포기
    else lastPrevAt = Date.now();
  }

  function load() {
    const raw = safeGet(KEY);
    if (raw) {
      let parsed = null;
      try {
        parsed = JSON.parse(raw);
      } catch (e) {
        // 저장된 글이 깨져 읽히지 않아도, 빈 상태로 덮어써 원본을 잃지 않도록
        // 원본을 그대로 BROKEN_KEY 에 남겨 둡니다.
        console.warn('저장된 데이터를 읽지 못했습니다. 원본을 따로 보관합니다.', e);
        safeSet(BROKEN_KEY, raw);
        loadProblem = '저장된 글을 읽지 못했어요. 원본은 따로 보관해 두었습니다.';
      }

      if (parsed && typeof parsed === 'object') {
        state = normalize(parsed);
        lastSavedJSON = raw;
      } else {
        // 읽지 못한 원본 대신 사본(PREV_KEY)이 있으면 그 내용으로 엽니다.
        const prevRaw = safeGet(PREV_KEY);
        if (prevRaw) {
          try {
            state = normalize(JSON.parse(prevRaw));
            lastSavedJSON = '';
            loadProblem = '이전 저장본으로 열었어요. 원본은 따로 보관해 두었습니다.';
          } catch (e2) { /* 사본도 읽지 못하면 원본은 그대로 두고 빈 상태로 시작 */ }
        }
      }
    }
    if (migrate()) save();
    return state;
  }

  function save() {
    state.settings.updatedAt = new Date().toISOString();

    let json;
    try {
      json = JSON.stringify(state);
    } catch (e) {
      console.warn('저장 실패', e);
      lastSaveOk = false;
      noticeSaveFailure(e);
      return false;
    }

    keepPrev(lastSavedJSON);      // 직전 상태 사본(자리가 모자라면 사본을 포기함)

    try {
      localStorage.setItem(KEY, json);
      lastSavedJSON = json;
      lastSaveOk = true;
      return true;
    } catch (e) {
      // 용량이 모자라면 사본을 먼저 지우고 본 데이터 저장을 다시 시도합니다.
      safeDel(PREV_KEY);
      try {
        localStorage.setItem(KEY, json);
        lastSavedJSON = json;
        lastSaveOk = true;
        return true;
      } catch (e2) {
        console.warn('저장 실패', e2);
        lastSaveOk = false;
        noticeSaveFailure(e2);
        return false;
      }
    }
  }

  function loadNotice() { return loadProblem; }

  // 저장이 실패했을 때 조용히 넘기지 않고 꼭 알려 줍니다(너무 자주 뜨지 않게 8초에 한 번).
  function noticeSaveFailure(e) {
    const now = Date.now();
    if (now - lastFailNoticeAt < 8000) return;
    lastFailNoticeAt = now;
    if (window.UI && typeof UI.toast === 'function') {
      UI.toast('저장 공간이 가득 차 방금 내용을 저장하지 못했어요. 사진을 줄이거나 백업 후 정리해 주세요.', 5200);
    }
  }

  function lastSaveOk_() { return lastSaveOk; }

  function all(name) {
    const c = COLLECTIONS[name];
    return c ? state[name][c.key] : [];
  }

  function find(name, id) {
    return all(name).find(function (x) { return x.id === id; }) || null;
  }

  function add(name, item) {
    const c = COLLECTIONS[name];
    if (!c) return null;
    const now = new Date().toISOString();
    const row = Object.assign({ id: uid(name.slice(0, 3)), createdAt: now, updatedAt: now }, item);
    state[name][c.key].push(row);
    save();
    notify();
    return row;
  }

  function update(name, id, patch) {
    const row = find(name, id);
    if (!row) return null;
    Object.assign(row, patch, { updatedAt: new Date().toISOString() });
    save();
    notify();
    return row;
  }

  function remove(name, id) {
    const c = COLLECTIONS[name];
    if (!c) return false;
    const arr = state[name][c.key];
    const i = arr.findIndex(function (x) { return x.id === id; });
    if (i < 0) return false;
    arr.splice(i, 1);
    save();
    notify();
    return true;
  }

  function counts() {
    const out = {};
    Object.keys(COLLECTIONS).forEach(function (name) {
      out[name] = all(name).length;
    });
    return out;
  }

  function sampleCount() {
    let n = 0;
    Object.keys(COLLECTIONS).forEach(function (name) {
      n += all(name).filter(function (x) { return x.sample; }).length;
    });
    return n;
  }

  function clearSamples() {
    let n = 0;
    Object.keys(COLLECTIONS).forEach(function (name) {
      const k = COLLECTIONS[name].key;
      const before = state[name][k].length;
      state[name][k] = state[name][k].filter(function (x) { return !x.sample; });
      n += before - state[name][k].length;
    });
    save();
    notify();
    return n;
  }

  function reset() {
    state = blank();
    state.settings.seeded = true; // 다시 샘플이 생기지 않도록
    // 함께 보관하던 안전 사본도 지웁니다(모든 데이터 지우기).
    lastSavedJSON = '';
    lastPrevAt = 0;
    safeDel(PREV_KEY);
    safeDel(BROKEN_KEY);
    safeDel(BEFORE_KEY);
    save();
    notify();
    // 일기 사진·동영상, 카드 혜택 캡처, 꿈 사진도 함께 지웁니다(IndexedDB).
    if (window.MediaStore) {
      window.MediaStore.clear().catch(function () {});
    }
  }

  /* ---------- 사진 보관함(IndexedDB) 정리 ---------- */
  // 지금 앱 데이터가 쓰고 있는 사진 id (일기·카드·꿈)
  function mediaIdsInUse() {
    const ids = [];
    const MS = window.MediaStore;
    state.diary.entries.forEach(function (e) {
      (Array.isArray(e.media) ? e.media : []).forEach(function (m) {
        if (m && m.id) ids.push(String(m.id));
      });
    });
    if (MS && MS.idOfRef) {
      state.card.items.forEach(function (c) {
        (Array.isArray(c.photos) ? c.photos : []).forEach(function (src) {
          const id = MS.idOfRef(src);
          if (id) ids.push(id);
        });
      });
      state.dream.items.forEach(function (d) {
        const id = MS.idOfRef(d.photo);
        if (id) ids.push(id);
      });
    }
    if (MS && MS.idOfRef) {
      state.recipe.items.forEach(function (r) {
        (Array.isArray(r.photos) ? r.photos : []).forEach(function (src) {
          const id = MS.idOfRef(src);
          if (id) ids.push(id);
        });
      });
    }
    return ids;
  }

  /**
   * 더 이상 쓰지 않는 사진만 보관함에서 지웁니다.
   * (다른 카드·일기·꿈이 같은 사진을 쓰고 있으면 그대로 남깁니다)
   */
  function pruneMedia(ids) {
    const MS = window.MediaStore;
    if (!MS || !ids || !ids.length) return Promise.resolve(0);
    const inUse = new Set(mediaIdsInUse());
    const gone = [];
    ids.forEach(function (id) {
      const key = String(id || '');
      if (key && !inUse.has(key) && gone.indexOf(key) < 0) gone.push(key);
    });
    if (!gone.length) return Promise.resolve(0);
    return MS.delMany(gone).catch(function () { return 0; });
  }

  /**
   * 사진 id(`media_<타임스탬프 base36><무작위 5자>`)에서 만든 시각(ms)을 꺼냅니다.
   * 알아볼 수 없는 id 는 0 을 돌려줍니다.
   */
  function mediaTimeOf(id) {
    const m = /^media_([0-9a-z]+)$/i.exec(String(id || ''));
    if (!m) return 0;
    const s = m[1];
    const lens = [8, 7];
    for (let i = 0; i < lens.length; i++) {
      const len = lens[i];
      if (s.length < len) continue;
      const n = parseInt(s.slice(0, len), 36);
      // 2016-01-01 ~ 2100-01-01 사이면 진짜 시각으로 봅니다
      if (isFinite(n) && n >= 1451606400000 && n <= 4102444800000) return n;
    }
    return 0;
  }

  /**
   * 사진 보관함에 있지만 지금 어느 기록도 쓰지 않는 사진(미연결)을 찾습니다.
   * 레시피가 구버전 화면 때문에 통째로 지워졌을 때 사진을 되살리는 데 씁니다.
   * @returns Promise<{ supported, total, orphans, images:[{id,type,size,at}], videos:[{id,type,size,at}] }>
   */
  function findOrphanMedia() {
    const MS = window.MediaStore;
    if (!MS || !MS.supported || !MS.supported() || !MS.allItems) {
      return Promise.resolve({ supported: false, total: 0, orphans: 0, images: [], videos: [] });
    }
    const inUse = new Set(mediaIdsInUse());

    return MS.allItems().then(function (list) {
      const images = [];
      const videos = [];
      let orphans = 0;
      list.forEach(function (it) {
        const id = String(it && it.id ? it.id : '');
        if (!id || inUse.has(id)) return;
        orphans += 1;
        const blob = it.blob;
        const type = blob && blob.type ? String(blob.type) : '';
        const row = {
          id: id,
          type: type,
          size: blob && blob.size ? Number(blob.size) : 0,
          at: mediaTimeOf(id)
        };
        // 동영상은 일기용이므로 레시피 복구에서 뺍니다(글자 없는 형식은 사진으로 봅니다).
        if (type.indexOf('video/') === 0) videos.push(row);
        else images.push(row);
      });

      // 시간순으로 정렬합니다(시각을 모르는 사진은 뒤로).
      images.sort(function (a, b) {
        if (a.at && b.at) return a.at - b.at;
        if (a.at) return -1;
        if (b.at) return 1;
        return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
      });

      return { supported: true, total: list.length, orphans: orphans, images: images, videos: videos };
    });
  }

  /* ---------- 안전 사본(직전 상태) ---------- */
  function snapshotOf(key) {
    const raw = safeGet(key);
    if (!raw) return null;
    let data = null;
    try { data = JSON.parse(raw); } catch (e) { return { at: null, bytes: raw.length, counts: null, readable: false }; }
    const n = normalize(data);
    const counts = {};
    Object.keys(COLLECTIONS).forEach(function (name) { counts[name] = n[name][COLLECTIONS[name].key].length; });
    counts.pages = n.page.items.filter(function (x) { return String(x.body || '').trim() !== ''; }).length;
    return { at: (n.settings && n.settings.updatedAt) || null, bytes: raw.length, counts: counts, readable: true };
  }

  function prevSnapshot() { return snapshotOf(PREV_KEY); }
  function brokenSnapshot() { return snapshotOf(BROKEN_KEY); }

  /**
   * 직전 상태 사본으로 되돌립니다. 되돌리기 직전 내용도 따로 보관해 둡니다.
   */
  function restorePrev() {
    const raw = safeGet(PREV_KEY);
    if (!raw) return null;
    let data;
    try { data = JSON.parse(raw); } catch (e) { return null; }

    const now = safeGet(KEY);
    if (now) safeSet(BEFORE_KEY, now);

    state = normalize(data);
    state.settings.seeded = true;
    lastSavedJSON = raw;        // 사본을 지우지 않도록 같은 내용으로 저장
    loadProblem = '';
    save();
    notify();
    const counts = {};
    Object.keys(COLLECTIONS).forEach(function (name) { counts[name] = all(name).length; });
    counts.pages = writtenPages();
    return { counts: counts };
  }

  /**
   * 예전 버전이 localStorage에 넣어 두었던 카드 혜택 캡처·꿈 사진(data: URL)을
   * 사진 보관함(IndexedDB)으로 옮기고, localStorage에는 가벼운 참조(idb:…)만 남깁니다.
   * · 보관함 저장이 성공한 건만 치환합니다(사진을 잃지 않도록).
   */
  function migrateEmbeddedPhotos() {
    const MS = window.MediaStore;
    if (!MS || !MS.supported() || !MS.isEmbeddedPhoto) {
      return Promise.resolve({ moved: 0, failed: 0, left: 0 });
    }

    const jobs = [];
    state.card.items.forEach(function (c) {
      if (!Array.isArray(c.photos)) return;
      c.photos.forEach(function (src, i) {
        if (MS.isEmbeddedPhoto(src)) jobs.push({ row: c, index: i });
      });
    });
    state.dream.items.forEach(function (d) {
      if (MS.isEmbeddedPhoto(d.photo)) jobs.push({ row: d, index: -1 });
    });
    state.recipe.items.forEach(function (r) {
      if (!Array.isArray(r.photos)) return;
      r.photos.forEach(function (src, i) {
        if (MS.isEmbeddedPhoto(src)) jobs.push({ row: r, index: i });
      });
    });
    if (!jobs.length) return Promise.resolve({ moved: 0, failed: 0, left: 0 });

    let moved = 0, failed = 0;
    let chain = Promise.resolve();
    jobs.forEach(function (job) {
      chain = chain.then(function () {
        const cur = job.index >= 0 ? job.row.photos[job.index] : job.row.photo;
        if (!MS.isEmbeddedPhoto(cur)) return null;   // 이미 처리됨
        const id = uid('media');
        return MS.putDataUrl(id, cur).then(function () {
          if (job.index >= 0) job.row.photos[job.index] = MS.refOf(id);
          else job.row.photo = MS.refOf(id);
          moved += 1;
          save();                                     // 한 장씩 바로 저장해 용량을 확보
        }).catch(function (e) {
          failed += 1;
          console.warn('사진을 보관함으로 옮기지 못했습니다.', e);
        });
      });
    });

    return chain.then(function () {
      if (moved) {
        save();
        notify();
        console.info('사진 ' + moved + '장을 사진 보관함(IndexedDB)으로 옮겼습니다.');
      }
      return { moved: moved, failed: failed, left: jobs.length - moved };
    });
  }

  /* ---------- 다이어리 한 장(날짜별 줄노트) ---------- */
  function pageOf(date) {
    return state.page.items.find(function (x) { return x.date === date; }) || null;
  }

  function savePage(date, body) {
    const row = pageOf(date);
    if (row) {
      row.body = body;
      row.updatedAt = new Date().toISOString();
      save();
      return row;
    }
    return add('page', { date: date, body: body });
  }

  function writtenPages() {
    return state.page.items.filter(function (x) { return String(x.body || '').trim() !== ''; }).length;
  }

  /* ---------- 일기 잠금 ---------- */
  // 4자리 PIN을 바로 알아보기 어렵게 만들기만 하는 화면 잠금용 해시입니다.
  // (저장된 일기 자체를 암호화하지는 않습니다.)
  function hashPin(pin, salt) {
    let s = String(salt) + '|' + String(pin) + '|' + String(salt);
    let h1 = 0x811c9dc5 >>> 0;
    let h2 = 0x9e3779b9 >>> 0;
    for (let round = 0; round < 4000; round++) {
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i) + (round & 0xff);
        h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
        h2 = (Math.imul(h2 + c, 2654435761) >>> 0);
      }
      h1 = (h1 ^ (h2 >>> 7)) >>> 0;
      s = h1.toString(36) + h2.toString(36) + round.toString(36);
    }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }

  function diaryLock() {
    if (!state.settings.diaryLock) {
      state.settings.diaryLock = { enabled: false, hash: '', salt: '', webauthn: null, updatedAt: null };
    }
    return state.settings.diaryLock;
  }

  function lockReady() {
    const l = diaryLock();
    return !!(l.enabled && l.hash && l.salt);
  }

  // 비밀번호가 정해져 있는지 (일기·꿈이 함께 쓰는 4자리)
  function pinReady() {
    const l = diaryLock();
    return !!(l.hash && l.salt);
  }

  function setDiaryPin(pin, opts) {
    const p = String(pin || '').replace(/[^0-9]/g, '');
    if (!/^\d{4}$/.test(p)) return false;
    const l = diaryLock();
    const had = !!(l.hash && l.salt);
    l.salt = uid('s');
    l.hash = hashPin(p, l.salt);
    // 처음 정할 때는 일기 잠금을 켭니다. 이미 쓰던 비밀번호를 바꿀 때는 켜짐/꺼짐을 그대로 둡니다.
    if (!had && (!opts || opts.enable !== false)) l.enabled = true;
    l.updatedAt = new Date().toISOString();
    save();
    return true;
  }

  function checkDiaryPin(pin) {
    const l = diaryLock();
    if (!l.hash || !l.salt) return false;
    const p = String(pin || '').replace(/[^0-9]/g, '');
    if (!/^\d{4}$/.test(p)) return false;
    return hashPin(p, l.salt) === l.hash;
  }

  function setDiaryLockEnabled(on) {
    const l = diaryLock();
    if (on && !l.hash) return false;
    l.enabled = !!on;
    // 잠금을 끄면 지문 등록도 함께 해제합니다(꿈 잠금이 남아 있으면 지문을 그대로 둡니다).
    if (!l.enabled && !dreamLockReady()) l.webauthn = null;
    l.updatedAt = new Date().toISOString();
    save();
    return true;
  }

  /* ---------- 꿈 잠금 (일기와 같은 4자리 비밀번호) ---------- */
  function dreamLock() {
    if (!state.settings.dreamLock || typeof state.settings.dreamLock !== 'object') {
      state.settings.dreamLock = { enabled: false, updatedAt: null };
    }
    return state.settings.dreamLock;
  }

  function dreamLockReady() {
    const d = dreamLock();
    return !!(d.enabled && pinReady());
  }

  function setDreamLockEnabled(on) {
    if (on && !pinReady()) return false;   // 비밀번호가 없으면 먼저 만들어야 합니다.
    const d = dreamLock();
    d.enabled = !!on;
    d.updatedAt = new Date().toISOString();
    save();
    return true;
  }

  // 지문(생체인증) 등록 정보 — 자격증명 id만 저장합니다.
  function setDiaryWebauthn(info) {
    const l = diaryLock();
    l.webauthn = info && info.id ? { id: String(info.id), addedAt: new Date().toISOString() } : null;
    l.updatedAt = new Date().toISOString();
    save();
    return l.webauthn;
  }

  function clearDiaryLock() {
    state.settings.diaryLock = { enabled: false, hash: '', salt: '', webauthn: null, updatedAt: new Date().toISOString() };
    state.settings.dreamLock = { enabled: false, updatedAt: new Date().toISOString() };
    save();
  }

  /* ---------- 테마 ---------- */
  function setTheme(theme) {
    state.settings.theme = Object.assign({}, THEME_DEFAULT, state.settings.theme || {}, theme || {});
    save();
    return state.settings.theme;
  }

  /* ---------- 일반 가계부 기간 시작일·예산 ---------- */
  function financeSettings() {
    state.settings.finance = cleanFinanceSettings(state.settings.finance);
    return state.settings.finance;
  }

  function setFinanceSettings(patch) {
    state.settings.finance = cleanFinanceSettings(Object.assign({}, financeSettings(), patch || {}));
    save();
    notify();
    return state.settings.finance;
  }

  /* ---------- 직접 추가한 카테고리 ---------- */
  function customCats(book, type) {
    const s = state.settings;
    if (!s.cats || !s.cats[book] || !s.cats[book][type]) return [];
    return s.cats[book][type].slice();
  }

  function addCustomCat(book, type, name) {
    const n = String(name || '').trim();
    if (!n) return false;
    if (!state.settings.cats) state.settings.cats = { general: { expense: [], income: [] }, invest: { expense: [], income: [] } };
    if (!state.settings.cats[book]) state.settings.cats[book] = { expense: [], income: [] };
    const arr = state.settings.cats[book][type] || (state.settings.cats[book][type] = []);
    if (arr.indexOf(n) >= 0) return false;
    arr.push(n);
    save();
    return true;
  }

  /* ---------- 카테고리 목록 (기본값을 고치거나 지울 수 있게) ---------- */
  function cleanLabelList(arr) {
    if (Object.prototype.toString.call(arr) !== '[object Array]') return null;
    const out = [];
    arr.forEach(function (v) {
      const s = String(v == null ? '' : v).trim().slice(0, 24);
      if (s && out.indexOf(s) < 0) out.push(s);
    });
    return out;
  }

  function cleanCatList(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const out = {};
    ['general', 'invest'].forEach(function (b) {
      const src = raw[b];
      if (!src || typeof src !== 'object') return;
      ['expense', 'income'].forEach(function (t) {
        const list = cleanLabelList(src[t]);
        if (!list) return;
        if (!out[b]) out[b] = {};
        out[b][t] = list;
      });
    });
    return Object.keys(out).length ? out : null;
  }

  function defaultCats(book, type) {
    const base = (CAT_DEFAULTS[book] && CAT_DEFAULTS[book][type]) ? CAT_DEFAULTS[book][type].slice() : [];
    customCats(book, type).forEach(function (c) { if (base.indexOf(c) < 0) base.push(c); });
    return base;
  }

  // settings.catList 가 있으면 그게 정답, 없으면 기본값 + 예전에 직접 넣은 것
  function catList(book, type) {
    const cl = state.settings.catList;
    if (cl && cl[book] && Object.prototype.toString.call(cl[book][type]) === '[object Array]') {
      return cl[book][type].slice();
    }
    return defaultCats(book, type);
  }

  function ensureCatList() {
    if (!state.settings.catList) state.settings.catList = {};
    const cl = state.settings.catList;
    ['general', 'invest'].forEach(function (b) {
      if (!cl[b]) cl[b] = {};
      ['expense', 'income'].forEach(function (t) {
        if (Object.prototype.toString.call(cl[b][t]) !== '[object Array]') {
          cl[b][t] = defaultCats(b, t);
        }
      });
    });
    return cl;
  }

  function writeCatList(book, type, list) {
    const cl = ensureCatList();
    if (!cl[book]) cl[book] = {};
    cl[book][type] = cleanLabelList(list) || [];
    return cl[book][type];
  }

  function setCatList(book, type, list) {
    const arr = writeCatList(book, type, list);
    save();
    notify();
    return arr;
  }

  function addCategory(book, type, label) {
    const s = String(label == null ? '' : label).trim().slice(0, 24);
    if (!s) return false;
    const list = catList(book, type);
    if (list.indexOf(s) >= 0) return false;
    list.push(s);
    setCatList(book, type, list);
    return true;
  }

  // 이름을 바꾸면 지난 내역·고정 내역의 카테고리도 함께 바뀝니다.
  function renameCategory(book, type, from, to) {
    const a = String(from == null ? '' : from).trim();
    const b = String(to == null ? '' : to).trim().slice(0, 24);
    if (!a || !b) return false;
    const list = catList(book, type);
    const i = list.indexOf(a);
    if (i < 0) return false;
    if (a === b) return true;
    if (list.indexOf(b) >= 0) return false;
    list[i] = b;
    state.finance.items.forEach(function (x) {
      if ((x.book || 'general') === book && x.type === type && x.category === a) x.category = b;
    });
    state.recurring.items.forEach(function (r) {
      if (r.type === type && r.category === a) r.category = b;
    });
    setCatList(book, type, list);
    return true;
  }

  // 카테고리를 지워도 이미 적어 둔 내역은 그대로 남습니다.
  function removeCategory(book, type, label) {
    const s = String(label == null ? '' : label).trim();
    const list = catList(book, type).filter(function (c) { return c !== s; });
    setCatList(book, type, list);
    return true;
  }

  function resetCatList(book, type) {
    const cl = state.settings.catList;
    if (cl && cl[book]) {
      delete cl[book][type];
      if (!Object.keys(cl[book]).length) delete cl[book];
    }
    save();
    notify();
    return catList(book, type);
  }

  /* ---------- 고정 수입/지출 ---------- */
  function pad2(n) { return String(n).padStart(2, '0'); }

  function cleanRule(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const type = r.type === 'income' ? 'income' : 'expense';
    const day = Math.min(31, Math.max(1, Math.round(Number(r.day) || 1)));
    const amount = Math.max(0, Math.round(Number(String(r.amount == null ? '' : r.amount).replace(/[^\d-]/g, '')) || 0));
    const category = String(r.category == null ? '' : r.category).trim().slice(0, 24) ||
      (type === 'income' ? '기타수입' : '🧾 기타');
    return {
      id: r.id ? String(r.id) : uid('rec'),
      name: String(r.name == null ? '' : r.name).trim().slice(0, 40) || '고정 항목',
      type: type,
      amount: amount,
      day: day,
      category: category,
      method: String(r.method == null ? '' : r.method).trim().slice(0, 12) || '현금',
      active: r.active === false ? false : true,
      postedMonths: (function () {
        const list = Array.isArray(r.postedMonths) ? r.postedMonths.filter(function (v) { return /^\d{4}-\d{2}$/.test(String(v)); }) : [];
        const last = typeof r.lastPosted === 'string' ? r.lastPosted : '';
        if (last && list.indexOf(last) < 0) list.push(last);
        return list.slice(-36);
      })(),
      createdAt: r.createdAt || new Date().toISOString(),
      updatedAt: r.updatedAt || null,
      lastPosted: typeof r.lastPosted === 'string' ? r.lastPosted : ''
    };
  }

  function recurringRules() {
    return state.recurring.items.slice().sort(function (a, b) {
      if (a.day !== b.day) return a.day - b.day;
      return String(a.name).localeCompare(String(b.name));
    });
  }

  function addRecurring(rule) {
    const row = cleanRule(rule);
    row.createdAt = new Date().toISOString();
    row.updatedAt = row.createdAt;
    state.recurring.items.push(row);
    save();
    notify();
    return row;
  }

  function updateRecurring(id, patch) {
    const row = state.recurring.items.find(function (r) { return r.id === id; });
    if (!row) return null;
    const merged = cleanRule(Object.assign({}, row, patch || {}));
    merged.id = row.id;
    merged.createdAt = row.createdAt;
    merged.lastPosted = row.lastPosted;
    merged.postedMonths = (row.postedMonths || []).slice();
    merged.updatedAt = new Date().toISOString();
    Object.assign(row, merged);
    save();
    notify();
    return row;
  }

  function toggleRecurring(id) {
    const row = state.recurring.items.find(function (r) { return r.id === id; });
    if (!row) return null;
    row.active = row.active === false;
    row.updatedAt = new Date().toISOString();
    save();
    notify();
    return row;
  }

  function removeRecurring(id) {
    const i = state.recurring.items.findIndex(function (r) { return r.id === id; });
    if (i < 0) return false;
    state.recurring.items.splice(i, 1);
    save();
    notify();
    return true;
  }

  function recurringTotals() {
    const out = { income: 0, expense: 0 };
    state.recurring.items.forEach(function (r) {
      if (r.active === false) return;
      out[r.type === 'income' ? 'income' : 'expense'] += Number(r.amount) || 0;
    });
    return out;
  }

  function daysInMonth(y, m) { return new Date(y, m, 0).getDate(); }

  /**
   * 고정 수입/지출을 일반 가계부에 자동 기록합니다.
   * · 오늘 날짜 기준 이미 지난 날짜만 기록합니다.
   * · 같은 달(YYYY-MM)에 이미 기록된 건은 recurringKey / postedMonths 로 걸러 중복을 막습니다.
   * · opts.from / opts.to (YYYY-MM-DD) 를 주면 두 달에 걸친 기간의 달을 모두 체크합니다(기간 조회용).
   * · 규칙을 만들기 전 달은 채우지 않습니다.
   */
  function autoPostRecurring(when, opts) {
    const today = (when instanceof Date) ? when : new Date();
    const todayStr = iso(today);
    const thisYm = todayStr.slice(0, 7);
    const monthEnd = thisYm + '-' + pad2(daysInMonth(today.getFullYear(), today.getMonth() + 1));
    let from = opts && opts.from ? String(opts.from).slice(0, 10) : thisYm + '-01';
    let to = opts && opts.to ? String(opts.to).slice(0, 10) : monthEnd;
    if (from > to) { const tmp = from; from = to; to = tmp; }
    if (to > todayStr) to = todayStr;          // 아직 오지 않은 날은 기록하지 않습니다.
    if (from > to) return 0;

    // 기간에 걸친 달 목록
    const months = [];
    let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
    const endY = Number(to.slice(0, 4)), endM = Number(to.slice(5, 7));
    while (y < endY || (y === endY && m <= endM)) {
      months.push(y + '-' + pad2(m));
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }

    let added = 0, changed = false;

    state.recurring.items.forEach(function (r) {
      if (r.active === false) return;
      const madeYm = String(r.createdAt || '').slice(0, 7);
      if (!Array.isArray(r.postedMonths)) r.postedMonths = [];
      if (r.lastPosted && r.postedMonths.indexOf(r.lastPosted) < 0) r.postedMonths.push(r.lastPosted);

      months.forEach(function (mon) {
        if (madeYm && mon < madeYm) return;              // 규칙을 만들기 전 달
        if (r.postedMonths.indexOf(mon) >= 0) return;    // 이미 반영(지운 내역도 다시 생기지 않음)
        const yy = Number(mon.slice(0, 4)), mm = Number(mon.slice(5, 7));
        const day = Math.min(Math.max(1, Number(r.day) || 1), daysInMonth(yy, mm));
        const dateISO = mon + '-' + pad2(day);
        if (dateISO < from || dateISO > todayStr) return;
        const key = r.id + '@' + mon;
        const exists = state.finance.items.some(function (x) { return x.recurringKey === key; });
        if (!exists) {
          const now = new Date().toISOString();
          state.finance.items.push({
            id: uid('fin'),
            createdAt: now,
            updatedAt: now,
            date: dateISO,
            book: 'general',
            type: r.type === 'income' ? 'income' : 'expense',
            amount: Number(r.amount) || 0,
            category: r.category,
            method: r.method,
            memo: r.name,
            recurring: true,
            recurringKey: key,
            ruleId: r.id
          });
          added += 1;
        }
        r.postedMonths.push(mon);
        r.lastPosted = mon;
        changed = true;
      });
    });

    if (changed) { save(); notify(); }
    return added;
  }

  /* ---------- 백업 ---------- */
  function exportPayload() {
    const data = {
      version: VERSION,
      schedule: state.schedule,
      finance: state.finance,
      memo: state.memo,
      card: state.card,
      page: state.page,
      diary: state.diary,
      dream: state.dream,
      recipe: state.recipe,
      links: state.links,
      recurring: state.recurring,
      settings: state.settings
    };
    // 새 버전에서 생긴 모르는 데이터도 백업에 함께 담습니다.
    Object.keys(state).forEach(function (k) {
      if (k === 'app' || k === 'version' || k === 'settings' || COLLECTIONS[k]) return;
      data[k] = state[k];
    });
    return {
      app: 'my-diary-app',
      appVersion: APP_VERSION,
      exportedAt: new Date().toISOString(),
      data: JSON.parse(JSON.stringify(data))
    };
  }

  function importPayload(payload, mode) {
    const src = payload && payload.data ? payload.data : payload;
    if (!src || typeof src !== 'object') {
      throw new Error('백업 파일의 형식을 알 수 없습니다.');
    }
    const incoming = normalize(src);
    const result = { added: 0, cats: 0, replaced: false };

    if (mode === 'replace') {
      state = incoming;
      state.settings.seeded = true;
      result.replaced = true;
      Object.keys(COLLECTIONS).forEach(function (name) { result.added += all(name).length; });
    } else {
      Object.keys(COLLECTIONS).forEach(function (name) {
        const k = COLLECTIONS[name].key;
        const existing = new Set(state[name][k].map(function (x) { return x.id; }));
        incoming[name][k].forEach(function (row) {
          if (!existing.has(row.id)) {
            state[name][k].push(row);
            existing.add(row.id);
            result.added += 1;
          }
        });
      });
      state.settings.seeded = true;

      // 새 버전에서 생긴 모르는 데이터도 함께 살립니다.
      Object.keys(src).forEach(function (k) {
        if (k === 'app' || k === 'version' || k === 'settings' || COLLECTIONS[k]) return;
        if (state[k] === undefined) state[k] = src[k];
      });

      // 카테고리 목록은 겹치지 않게 합칩니다(사용자가 고친 목록이 있으면 그 기준).
      const inc = incoming.settings.catList;
      if (inc) {
        ['general', 'invest'].forEach(function (b) {
          if (!inc[b]) return;
          ['expense', 'income'].forEach(function (t) {
            if (!Array.isArray(inc[b][t])) return;
            const base = catList(b, t);
            let n = 0;
            inc[b][t].forEach(function (c) {
              if (base.indexOf(c) < 0) { base.push(c); n += 1; }
            });
            writeCatList(b, t, base);
            result.cats += n;
          });
        });
      }
    }

    save();
    notify();
    return result;
  }

  function storageBytes() {
    try { return new Blob([localStorage.getItem(KEY) || '']).size; }
    catch (e) { return (localStorage.getItem(KEY) || '').length; }
  }

  /* ---------- 샘플 데이터 ---------- */
  // 예시용 그림(사진 자리에 넣어 둘 따뜻한 새벽 풍경)을 캔버스로 그립니다.
  function samplePhoto() {
    try {
      const c = document.createElement('canvas');
      c.width = 720; c.height = 540;
      const x = c.getContext('2d');

      const sky = x.createLinearGradient(0, 0, 120, 540);
      sky.addColorStop(0, '#FBEFE0');
      sky.addColorStop(0.42, '#F6D8BE');
      sky.addColorStop(0.78, '#EFC3A0');
      sky.addColorStop(1, '#E7B08A');
      x.fillStyle = sky;
      x.fillRect(0, 0, 720, 540);

      // 따뜻한 빛망울
      const bokeh = [
        [520, 150, 92, '255,248,232', 0.55],
        [610, 250, 58, '255,242,214', 0.45],
        [430, 96, 44, '255,250,238', 0.45],
        [180, 120, 70, '255,244,224', 0.35],
        [96, 250, 40, '255,247,230', 0.35],
        [300, 210, 30, '255,249,235', 0.30],
        [660, 90, 26, '255,252,242', 0.40],
        [250, 330, 54, '255,238,214', 0.30],
        [560, 360, 34, '255,240,220', 0.28]
      ];
      bokeh.forEach(function (b) {
        const g = x.createRadialGradient(b[0], b[1], 1, b[0], b[1], b[2]);
        g.addColorStop(0, 'rgba(' + b[3] + ',' + b[4] + ')');
        g.addColorStop(0.6, 'rgba(' + b[3] + ',' + (b[4] * 0.45).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(' + b[3] + ',0)');
        x.fillStyle = g;
        x.beginPath(); x.arc(b[0], b[1], b[2], 0, Math.PI * 2); x.fill();
      });

      // 은은한 세이지빛
      const sages = [[110, 420, 120, 0.16], [640, 470, 150, 0.14], [350, 500, 160, 0.12]];
      sages.forEach(function (b) {
        const g = x.createRadialGradient(b[0], b[1], 2, b[0], b[1], b[2]);
        g.addColorStop(0, 'rgba(126,148,120,' + b[3] + ')');
        g.addColorStop(1, 'rgba(126,148,120,0)');
        x.fillStyle = g;
        x.beginPath(); x.arc(b[0], b[1], b[2], 0, Math.PI * 2); x.fill();
      });

      // 부드러운 비네트
      const v = x.createRadialGradient(360, 270, 160, 360, 270, 470);
      v.addColorStop(0, 'rgba(120,80,50,0)');
      v.addColorStop(1, 'rgba(120,80,50,0.12)');
      x.fillStyle = v;
      x.fillRect(0, 0, 720, 540);

      return c.toDataURL('image/jpeg', 0.72);
    } catch (e) {
      return '';
    }
  }

  function seedSample() {
    const t = iso();
    const y = isoAdd(t, -1);
    const tm = isoAdd(t, 1);
    const d2 = isoAdd(t, 2);
    const d3 = isoAdd(t, 3);
    const d5 = isoAdd(t, -5);
    const d8 = isoAdd(t, -8);

    function task(date, text, extra) {
      return Object.assign({ date: date, text: text, done: false, star: false, time: '', sample: true }, extra || {});
    }
    function fin(date, book, type, amount, category, memo) {
      return { date: date, book: book, type: type, amount: amount, category: category, memo: memo || '', sample: true };
    }

    state.schedule.items = [
      task(t, '아침 스트레칭 10분', { time: '08:00', done: true }),
      task(t, '책 읽기 30분', { time: '09:30', star: true }),
      task(t, '저녁 장보기 (우유·달걀)', { time: '18:00' }),
      task(tm, '가방 정리하기', { star: true }),
      task(tm, '포인트 적립 확인', { time: '3번' }),
      task(d2, '미용실 예약 전화하기', { time: '1번', star: true }),
      task(d3, '주말 영화 보기', { time: '11:00' })
    ];

    state.finance.items = [
      fin(t, 'general', 'income', 45000, '중고거래', '안 쓰는 책 판매'),
      fin(t, 'general', 'expense', 5800, '🍽️ 외식', '친구와 커피'),
      fin(y, 'general', 'expense', 42300, '🍽️ 식비', '이번 주 장보기'),
      fin(isoAdd(t, -2), 'general', 'expense', 4200, '🚊 교통비', '버스·지하철'),
      fin(isoAdd(t, -3), 'general', 'expense', 12900, '📚 교육,책구매', '온라인 강의'),
      fin(t, 'invest', 'income', 176958, '카드테크', '카드 포인트 적립'),
      fin(t, 'invest', 'income', 128962, '포인트&현금', '포인트 전환'),
      fin(t, 'invest', 'income', 93784, '주식', '배당금 입금'),
      fin(t, 'invest', 'income', 3685, '투자', '소액 투자 수익'),
      fin(t, 'invest', 'expense', 4592, '기타', '거래 수수료'),
      fin(d5, 'invest', 'income', 84500, '주식', '매도 수익')
    ];

    state.page.items = [
      {
        date: t,
        body: '아침에 스트레칭 10분\n9시에 오늘 할 일 확인\n오후엔 책 읽고 장바구니 정리\n저녁엔 가족과 잠깐 산책',
        sample: true
      },
      {
        date: y,
        body: '장 보고 따뜻한 차 한 잔.\n내일은 미용실 예약 전화하기.',
        sample: true
      }
    ];

    state.card.items = [
      {
        issuer: 'A카드사', name: '샘플 카드 A', color: '#00A19C',
        target: 300000, current: 180000,
        payDay: '25일', expiry: '11/28',
        benefits: '여행·숙박 5% 적립, 해외 결제 수수료 무료\n국내 가맹점 1% 기본 적립 · 실적 30만원 이상',
        photos: [], sample: true
      },
      {
        issuer: 'B카드사', name: '샘플 카드 B', color: '#E4002B',
        target: 300000, current: 300000,
        payDay: '14일', expiry: '09/29',
        benefits: '간편결제 3% 적립(이벤트 시 5%), 커피 전문점 50% 할인\n전월실적 30만원 · 통신·공과금은 적립 제외',
        photos: [], sample: true
      },
      {
        issuer: 'C카드사', name: '샘플 카드 C', color: '#0046FF',
        target: 300000, current: 124500,
        payDay: '20일', expiry: '06/30',
        benefits: '1,000원 미만 절사 후 남은 금액 적립 · 자주 쓰는 곳 3%\n생활 요금·보험료 적립 제외',
        photos: [], sample: true
      }
    ];

    state.memo.items = [
      {
        text: '이번 달 체크리스트\n· 장보기 목록\n· 예약 확인\n· 청구서 정리',
        color: 'cream', pinned: true, sample: true
      },
      {
        text: '물 마시기 자주 하기',
        color: 'sage', pinned: false, sample: true
      },
      {
        text: '주말에 갈 곳\n- 동네 산책로\n- 주말 오후',
        color: 'rose', pinned: false, sample: true
      },
      {
        text: '이번 달 카드 실적 남은 금액 확인',
        color: 'sky', pinned: false, sample: true
      }
    ];

    state.diary.entries = [
      {
        date: t, mood: '🥰', title: '오늘의 기록',
        body: '오전에 책을 읽고 장바구니도 정리했다.\n저녁에는 가족과 잠깐 산책.\n내일은 미용실 예약 전화하기.',
        sample: true
      },
      {
        date: y, mood: '😊', title: '평범한 하루',
        body: '장을 보고 집에서 저녁을 먹었다. 날이 추워져서 따뜻한 차를 자주 마시는 중.',
        sample: true
      }
    ];

    state.dream.items = [
      {
        title: '매일 아침 30분, 나를 위한 시간',
        text: '일어나서 스트레칭 10분, 책 한 장 읽기.',
        target: '매일',
        photo: '',
        sample: true
      },
      {
        title: '가족과 함께하는 바다 여행',
        text: '내년 봄, 가족과 함께 바다 보러 가기.\n사진 많이 찍고 맛있는 것도 먹기.',
        target: '2027년 봄',
        photo: samplePhoto(),
        sample: true
      }
    ];

    // 모든 샘플에 id와 시간을 붙여, 고치기·지우기가 정상 동작하고 다시 열어도 남도록 합니다.
    Object.keys(COLLECTIONS).forEach(function (name) {
      const key = COLLECTIONS[name].key;
      state[name][key].forEach(function (row, i) {
        if (!row.id) row.id = uid(name.slice(0, 3));
        if (!row.createdAt) row.createdAt = new Date(Date.now() - (200 - i) * 60000).toISOString();
        if (!row.updatedAt) row.updatedAt = row.createdAt;
      });
    });

    state.settings.seeded = true;
    save();
    notify();
  }

  /* ---------- 초기화 ---------- */
  load();

  return {
    KEY: KEY,
    PREV_KEY: PREV_KEY,
    BROKEN_KEY: BROKEN_KEY,
    VERSION: VERSION,
    CACHE_VERSION: CACHE_VERSION,
    APP_VERSION: APP_VERSION,
    COLLECTIONS: COLLECTIONS,
    get state() { return state; },
    load: load,
    save: save,
    loadNotice: loadNotice,
    lastSaveOk: lastSaveOk_,
    mediaIdsInUse: mediaIdsInUse,
    findOrphanMedia: findOrphanMedia,
    mediaTimeOf: mediaTimeOf,
    prevSnapshot: prevSnapshot,
    brokenSnapshot: brokenSnapshot,
    restorePrev: restorePrev,
    pruneMedia: pruneMedia,
    migrateEmbeddedPhotos: migrateEmbeddedPhotos,
    all: all,
    find: find,
    add: add,
    update: update,
    remove: remove,
    counts: counts,
    sampleCount: sampleCount,
    clearSamples: clearSamples,
    reset: reset,
    exportPayload: exportPayload,
    importPayload: importPayload,
    storageBytes: storageBytes,
    pageOf: pageOf,
    savePage: savePage,
    writtenPages: writtenPages,
    setTheme: setTheme,
    diaryLock: diaryLock,
    lockReady: lockReady,
    pinReady: pinReady,
    setDiaryPin: setDiaryPin,
    checkDiaryPin: checkDiaryPin,
    setDiaryLockEnabled: setDiaryLockEnabled,
    dreamLock: dreamLock,
    dreamLockReady: dreamLockReady,
    setDreamLockEnabled: setDreamLockEnabled,
    setDiaryWebauthn: setDiaryWebauthn,
    clearDiaryLock: clearDiaryLock,
    customCats: customCats,
    addCustomCat: addCustomCat,
    financeSettings: financeSettings,
    setFinanceSettings: setFinanceSettings,
    CAT_DEFAULTS: CAT_DEFAULTS,
    catList: catList,
    setCatList: setCatList,
    addCategory: addCategory,
    renameCategory: renameCategory,
    removeCategory: removeCategory,
    resetCatList: resetCatList,
    recurringRules: recurringRules,
    addRecurring: addRecurring,
    updateRecurring: updateRecurring,
    toggleRecurring: toggleRecurring,
    removeRecurring: removeRecurring,
    recurringTotals: recurringTotals,
    autoPostRecurring: autoPostRecurring,
    THEME_DEFAULT: THEME_DEFAULT,
    seedSample: seedSample,
    subscribe: function (fn) { listeners.push(fn); return function () { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; },
    uid: uid,
    iso: iso,
    isoAdd: isoAdd
  };
})();
