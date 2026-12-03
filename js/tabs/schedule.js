/* =========================================================
   tabs/schedule.js — 일정
   · 다이어리 : 종이 다이어리 한 장씩 넘기는 줄노트 뷰 (기본)
   · 달력    : 월간 캘린더 + 날짜별 할 일
   ========================================================= */
(function () {
  'use strict';
  const T = (window.Tabs = window.Tabs || {});
  const pad = function (n) { return String(n).padStart(2, '0'); };

  const ICON = {
    left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
    right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5l5 5 10-11"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.8.85-4.2 4.1 1 5.8L12 16.9l-5.2 2.75 1-5.8-4.2-4.1 5.8-.85z"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.6"/><path d="M16 16l4.2 4.2"/></svg>'
  };

  const LINE = 30;      // 줄노트 한 줄 높이(px)
  const MIN_LINES = 8;  // 노트 영역 최소 줄 수

  let host = null;
  let ym = UI.ymOf(UI.todayISO());
  let selected = UI.todayISO();
  let mode = (function () {
    try { return localStorage.getItem('myDiaryApp.scheduleMode') || 'paper'; } catch (e) { return 'paper'; }
  })();
  let saveTimer = null;
  let turning = false;
  let query = '';                 // 검색어
  let resizeTimer = null;
  let lastWidth = window.innerWidth;  // 마지막으로 확인한 창 너비
  let monthOpen = (function () {
    try { return localStorage.getItem('myDiaryApp.calMonthOpen') !== '0'; } catch (e) { return true; }
  })();
  let dayTurning = false;          // 하루 넘기는 애니메이션 중인지
  let swipedAt = 0;                // 방금 스와이프했는지(그 아래 클릭은 무시)
  let flashId = '';                // 방금 저장한 일정 — 타임라인에서 잠깐 반짝입니다

  /* ---------- 달력 막대 색 ---------- */
  // 따로 고른 색이 없으면 제목으로 다섯 가지만 나눕니다.
  //   · 생일·생신 → 노랑
  //   · 생리(월경) 일정 → 짙은 초록(진한 톤)
  //   · 아이(종원) 일정 → 연한 초록
  //   · 병원·검진·치과·한의원 같은 개인 예약 → 주황
  //   · 카드 납부·이자·자동이체처럼 정해진 납부·이체 → 보라
  //   · 그 밖의 모든 일정 → 기본 베이지
  // 색은 여덟 계열이고, 계열마다 연한 톤과 진한 톤 두 가지를 고를 수 있습니다.
  // 사용자가 수정 창에서 색을 직접 고르면 그 색이 늘 우선입니다.
  const PALETTE = {
    rose:        { bg: '#FEAAC1', fg: '#7A0522' },
    coral:       { bg: '#FDC2AA', fg: '#7C2303' },
    blue:        { bg: '#A7CBFB', fg: '#033277' },
    green:       { bg: '#A3F0C0', fg: '#04672F' },
    purple:      { bg: '#D3B6F6', fg: '#3A0773' },
    teal:        { bg: '#9FF4F3', fg: '#01656A' },
    gold:        { bg: '#FDDE9B', fg: '#7A4B00' },
    gray:        { bg: '#DDD6D0', fg: '#574533' },
    rose_deep:   { bg: '#A81B4F', fg: '#FFFFFF' },
    coral_deep:  { bg: '#B3441A', fg: '#FFFFFF' },
    blue_deep:   { bg: '#1F4FA8', fg: '#FFFFFF' },
    green_deep:  { bg: '#1B6E3C', fg: '#FFFFFF' },
    purple_deep: { bg: '#5B2E9E', fg: '#FFFFFF' },
    teal_deep:   { bg: '#0A6B70', fg: '#FFFFFF' },
    gold_deep:   { bg: '#966800', fg: '#FFFFFF' },
    gray_deep:   { bg: '#6B5B4B', fg: '#FFFFFF' }
  };
  const PALETTE_LABEL = {
    rose: '로즈 연한', coral: '코랄 연한', blue: '파랑 연한', green: '초록 연한',
    purple: '보라 연한', teal: '청록 연한', gold: '골드 연한', gray: '베이지 연한',
    rose_deep: '로즈 진한', coral_deep: '코랄 진한', blue_deep: '파랑 진한', green_deep: '초록 진한',
    purple_deep: '보라 진한', teal_deep: '청록 진한', gold_deep: '골드 진한', gray_deep: '베이지 진한'
  };
  // 8칸씩 두 줄 — 윗줄 연한 톤, 아랫줄은 같은 색의 진한 톤
  const PALETTE_ORDER = [
    'rose', 'coral', 'blue', 'green', 'purple', 'teal', 'gold', 'gray',
    'rose_deep', 'coral_deep', 'blue_deep', 'green_deep', 'purple_deep', 'teal_deep', 'gold_deep', 'gray_deep'
  ];
  const DEFAULT_COLOR = 'gray';   // 그 외 일정 → 따뜻한 베이지 톤(#DDD6D0)
  const PERIOD_COLOR = 'green_deep'; // 생리·월경 일정 → 짙은 초록(#1B6E3C 바탕 · 흰 글자)
  const CHILD_COLOR = 'green';    // 아이(종원) 일정 → 연한 초록(#A3F0C0 바탕 · 진한 초록 글자)
  const BIRTH_COLOR = 'gold';     // 생일·생신
  const HOSP_COLOR = 'coral';     // 병원·검진·치과 같은 개인 예약
  const PAY_COLOR = 'purple';     // 카드 납부·이자 등 정해진 납부·이체

  // 제목에서 찾는 낱말 — 실제 구글 캘린더 기록(2017~2028)에서 쓰신 표기를 기준으로 골랐습니다.
  //   생리: 생리 · 생리시작 · 생리통 · 월경 · PMS
  //   아이: 종원(종원이) · 아들 · 학교 · 휴교 · 방학 · 개학 · 급식 · 학부모 · 성교육 · WCA · 큐브 · 대회
  // '아이'와 '교정'은 낱말로 쓰였을 때만 봅니다.
  // (아이폰·미래아이·더모아이후·문법교정 같은 말에 잘못 걸리지 않게)
  const PERIOD_RE = /(생리|월경|PMS)/i;
  const CHILD_RE = /(종원|아들|학교|휴교|방학|개학|급식|학부모|성교육|WCA|큐브|대회)|(^|[^가-힣])아이([^가-힣]|$)|(^|[^가-힣])교정/i;

  // 생일·생신 — 노란색
  const BIRTH_RE = /(생일|생신|🎂)/;

  // 병원·검진·치과 등 개인 예약 — 주황색
  //   실제 달력 표기에서 쓰신 말을 골랐습니다. 예) 병원)산부인과, 치과예약, 독감접종, 유방정기검진
  const MED_RE = /(병원|의원|치과|한의원|진료|진찰|검진|내시경|초음파|엑스레이|산부인과|내과|외과|이비인후과|안과|피부과|정형외과|소아과|비뇨기과|신경외과|약국|처방|임플란트|스케일링|충치|레진|사랑니|접종|백신|가다실|독감|예방주사|혈압|혈액검사|건강검진|수술|입원|퇴원|한약|탕약|물리치료|도수치료|mri|조직검사|유방|자궁|방광염|대상포진|감기|몸살|장염)/i;

  // 납부·이체 — 카드 납부·대출이자·자동이체처럼 정해진 날 돈이 나가는 일정
  //   실제 달력 표기(2017~2028)에서 쓰신 말을 그대로 골랐습니다.
  //   강한 표기: 이것만 있으면 납부로 봅니다. 예) 25일)삼성카드결제, 18일)도시가스, kb손해보험 수기결제
  const PAY_STRONG_RE = /(지로|납입일|자동이체|자동결제|자동출금|수기결제|카뱅출금|계좌이체|이체확인|카드\s*결제|카드결제|카드\s*납부|대출금|도시가스|전기요금|수도요금|가스요금|관리비|공과금|보험3사|kb손보|정기보험|월드비전|마리아수녀회|상환|할부금|국민연금\s*(자동이체|결제|추납)|(적금|청약|저축)[^\n]{0,10}(입금|넣|이체))/i;
  //   약한 표기: 납부와 상관없는 맥락(아래 NOT_PAY_RE)이 없을 때만 납부로 봅니다.
  const PAY_WEAK_RE = /(납부|납입|추납|출금|청구서|이체|결제|보험|이자|요금|자동차세|재산세|주민세)/i;
  //   납부가 아닌 맥락 — 가입·신청·청구·혜택·한도·해지 등
  const NOT_PAY_RE = /(청구|가입|이벤트|한도|면제|해지|발급|신청|조회|비교|견적|영수증|보험용|이체액|급여이체|세금감면|무료|캐시백|포인트|적립|입금|상품권|쿠폰|개설|요금제|변경|고려)/i;
  //   강한 표기라도 납부가 아닌 줄 — 해지·개설·한도·혜택 안내
  const PAY_SKIP_RE = /(해지하기|계좌개설|요금제|보험료청구|지정대리인청구|이체한도|한도계좌|혜택|이벤트)/i;

  function autoColorKey(it) {
    // 제목(달력 막대에 보이는 글)만 보고 정합니다 — 메모에 숨어 있는 낱말 때문에 색이 달라지지 않게.
    // '화이자'는 '이자'로 잘못 읽히지 않도록 지우고 봅니다.
    const t = String((it && it.text) || '').replace(/화이자/g, ' ');
    if (BIRTH_RE.test(t)) return BIRTH_COLOR;                                        // ① 생일·생신
    if (PERIOD_RE.test(t)) return PERIOD_COLOR;                                      // ② 생리·월경 → 짙은 초록
    if (CHILD_RE.test(t)) return CHILD_COLOR;                                        // ③ 아이 일정 → 연한 초록
    if (MED_RE.test(t)) return HOSP_COLOR;                                          // ④ 병원·검진
    if (PAY_STRONG_RE.test(t) && !PAY_SKIP_RE.test(t)) return PAY_COLOR;             // ⑤ 납부·이체
    if (PAY_WEAK_RE.test(t) && !NOT_PAY_RE.test(t)) return PAY_COLOR;
    return DEFAULT_COLOR;                                                            // ⑥ 그 외
  }

  function hexFg(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return '#3B3026';
    const n = parseInt(m[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const L = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return L > 0.62 ? '#3B3026' : '#FFFFFF';
  }

  // 일정 하나의 색 { bg, fg, key } — 직접 고른 색이 없으면 생일은 노랑, 생리는 짙은 초록, 아이는 연한 초록, 병원은 주황, 납부·이체는 보라, 나머지는 베이지
  function colorOf(it) {
    const own = it && it.color ? String(it.color) : '';
    if (own && PALETTE[own]) return Object.assign({ key: own }, PALETTE[own]);
    if (/^#[0-9a-f]{6}$/i.test(own)) return { key: 'custom', bg: own, fg: hexFg(own) };
    const k = autoColorKey(it);
    return Object.assign({ key: k }, PALETTE[k]);
  }

  function colorVars(it) {
    const c = colorOf(it);
    return '--cb:' + c.bg + ';--cf:' + c.fg;
  }

  /* ---------- 막대/점 보기 ---------- */
  let chipMode = (function () {
    try { return localStorage.getItem('myDiaryApp.calView') === 'dot' ? 'dot' : 'bar'; } catch (e) { return 'bar'; }
  })();

  function chipsPerDay() {
    const w = window.innerWidth || 390;
    if (w >= 768) return 6;
    if (w >= 600) return 5;
    if (w >= 400) return 4;
    return 3;
  }

  function setChipMode(m) {
    chipMode = m === 'dot' ? 'dot' : 'bar';
    try { localStorage.setItem('myDiaryApp.calView', chipMode); } catch (e) {}
    render();
  }

  /* ---------- 공통 ---------- */
  function itemsOf(date) {
    return Store.all('schedule').filter(function (x) { return x.date === date; });
  }

  function sortItems(list) {
    return list.slice().sort(function (a, b) {
      if (!!a.done !== !!b.done) return a.done ? 1 : -1;
      if (!!a.star !== !!b.star) return a.star ? -1 : 1;
      const ta = String(a.time || ''), tb = String(b.time || '');
      if (ta !== tb) { if (!ta) return 1; if (!tb) return -1; return ta.localeCompare(tb, 'ko'); }
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
  }

  /* ---------- 시간(타임라인 위치) ---------- */
  // 저장된 time 값을 ‘몇 분’으로 읽습니다. 시간이 아니면 null → 위쪽 ‘종일·시간 미지정’ 칸으로.
  //   '02:00' · '2:30' · '오후 2시' · '14시' · '1' → 분 / '' · '3번' · '아침' → null
  function hhmm(apRaw, h, mi) {
    const ap = String(apRaw || '').toLowerCase();
    if (!(h >= 0 && h <= 23) || !(mi >= 0 && mi <= 59)) return null;
    if ((ap === '오후' || ap === 'pm') && h < 12) h += 12;
    if ((ap === '오전' || ap === 'am') && h === 12) h = 0;
    return h * 60 + mi;
  }

  function parseTime(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    let m = /(오전|오후|am|pm)?\s*(\d{1,2})\s*[:：]\s*(\d{1,2})/i.exec(s);
    if (m) return hhmm(m[1], Number(m[2]), Number(m[3]));
    m = /(오전|오후|am|pm)?\s*(\d{1,2})\s*(?:시|時)/i.exec(s);
    if (m) {
      const rest = s.slice(m.index + m[0].length);
      const mm = /(\d{1,2})\s*분/.exec(rest);
      return hhmm(m[1], Number(m[2]), mm ? Number(mm[1]) : 0);
    }
    if (/^\d{1,2}$/.test(s)) return hhmm('', Number(s), 0);
    return null;
  }

  function minutesOf(it) { return parseTime(it && it.time); }

  // 구글 캘린더처럼 ‘오전 12시 … 오후 11시’
  function timeLabel(h) {
    if (h === 0) return '오전 12시';
    if (h < 12) return '오전 ' + h + '시';
    if (h === 12) return '오후 12시';
    return '오후 ' + (h - 12) + '시';
  }

  function setMode(m) {
    if (mode === m) return;
    pinNote();
    mode = m;
    query = '';
    try { localStorage.setItem('myDiaryApp.scheduleMode', m); } catch (e) {}
    render();
    window.scrollTo(0, 0);
  }

  function searchHTML() {
    const q = query;
    return '' +
      '<form class="searchbar" id="sched-search" autocomplete="off" role="search">' +
        '<span class="sb-icon" aria-hidden="true">' + ICON.search + '</span>' +
        '<input id="sched-q" type="text" inputmode="search" enterkeyhint="search" ' +
          'placeholder="일정·다이어리·메모 검색 (예: 생리, 치과)" aria-label="일정·다이어리·메모 검색" ' +
          'value="' + UI.esc(q) + '">' +
        '<button type="button" class="sb-clear" id="sb-clear" aria-label="검색 지우기"' + (q ? '' : ' hidden') + '>✕</button>' +
      '</form>' +
      '<div class="search-panel" id="search-panel"' + (q ? '' : ' hidden') + '></div>';
  }

  function modeSwitchHTML() {
    return '<div class="seg seg-top">' +
      '<button type="button" data-mode="paper" class="' + (mode === 'paper' ? 'is-on' : '') + '">📖 다이어리</button>' +
      '<button type="button" data-mode="calendar" class="' + (mode === 'calendar' ? 'is-on' : '') + '">📅 달력</button>' +
    '</div>';
  }

  /* ---------- 종이 다이어리 ---------- */
  function paperHTML() {
    const date = selected;
    const today = UI.todayISO();
    const page = Store.pageOf(date);
    const body = page ? (page.body || '') : '';
    const todos = sortItems(itemsOf(date));
    const week = UI.isoWeek(date);
    const d = UI.parseISO(date);
    const rel = date === today ? '오늘' : (date === UI.isoAdd(today, 1) ? '내일' : (date === UI.isoAdd(today, -1) ? '어제' : ''));

    const rows = todos.map(function (it) {
      return '<div class="pp-row' + (it.done ? ' is-done' : '') + '" data-id="' + it.id + '">' +
        '<button type="button" class="pp-dot" data-act="toggle" aria-label="완료 표시" aria-pressed="' + (it.done ? 'true' : 'false') + '">' +
          '<span class="dot-mark">•</span><span class="check-mark">✓</span>' +
        '</button>' +
        '<button type="button" class="pp-txt" data-act="edit">' +
          '<span class="pp-label">' + UI.esc(it.text) + '</span>' +
          (it.star ? ' <span class="pp-star">★</span>' : '') +
          (it.time ? ' <span class="pp-time">' + UI.esc(it.time) + '</span>' : '') +
        '</button>' +
      '</div>';
    }).join('');

    return '' +
      '<div class="pp-slot" id="pp-slot">' +
        '<div class="pp" id="pp">' +
          '<div class="pp-tape"></div>' +
          '<div class="pp-head">' +
            '<div class="pp-head-top">' +
              '<span class="pp-year">' + d.getFullYear() + '</span>' +
              '<span class="pp-week">WEEK ' + week + '</span>' +
            '</div>' +
            '<div class="pp-date">' +
              '<span class="pp-dow">' + UI.enDow(date) + '</span>' +
              '<div class="pp-date-main">' +
                '<span class="pp-mon">' + UI.enMon(date) + '</span>' +
                '<span class="pp-day">' + d.getDate() + '</span>' +
              '</div>' +
            '</div>' +
            (rel ? '<span class="pp-rel">' + rel + '</span>' : '') +
          '</div>' +
          '<div class="pp-body">' +
            '<textarea class="pp-note" id="pp-note" spellcheck="false" rows="' + MIN_LINES + '" ' +
              'placeholder="오늘 있었던 일, 기억해 둘 것…" aria-label="' + UI.koDateFull(date) + ' 메모">' + UI.esc(body) + '</textarea>' +
          '</div>' +
          '<div class="pp-todo">' +
            '<div class="pp-todo-label">TO DO:</div>' +
            (rows || '<div class="pp-todo-empty">아직 할 일이 없어요. 아래 줄에 적어 보세요.</div>') +
            '<form class="pp-add" id="pp-add" autocomplete="off">' +
              '<span class="pp-dot is-add"><span class="dot-mark">•</span></span>' +
              '<input type="text" name="text" maxlength="200" placeholder="할 일 적기" enterkeyhint="done" aria-label="할 일 추가">' +
            '</form>' +
          '</div>' +
          '<div class="pp-foot">' +
            '<span>' + d.getFullYear() + '. ' + pad(d.getMonth() + 1) + '.</span>' +
            '<span class="pp-foot-mid">' + UI.WEEK[d.getDay()] + '요일</span>' +
            '<span>' + pad(d.getDate()) + '</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="pp-nav">' +
        '<button type="button" data-step="-1" aria-label="이전 날">◀ 이전 날</button>' +
        '<button type="button" data-step="today" class="pp-today">오늘</button>' +
        '<button type="button" data-step="1" aria-label="다음 날">다음 날 ▶</button>' +
      '</div>' +
      '<p class="pp-hint">좌우로 넘겨도 하루씩 넘어가요 · 적으면 바로 저장돼요</p>';
  }

  function fitNote() {
    const el = host && host.querySelector('#pp-note');
    if (!el) return;
    el.style.height = 'auto';
    const lines = Math.max(MIN_LINES, Math.ceil((el.scrollHeight - 2) / LINE));
    el.style.height = (lines * LINE) + 'px';
  }

  function pinNote() {
    const el = host && host.querySelector('#pp-note');
    if (!el) return;
    clearTimeout(saveTimer);
    const page = Store.pageOf(selected);
    if (!page && !el.value.trim()) return;
    if (page && page.body === el.value) return;
    Store.savePage(selected, el.value);
  }

  function go(step) {
    if (turning) return;
    pinNote();
    let dir, next;
    if (step === 'today') {
      const t = UI.todayISO();
      if (selected === t) { UI.toast('오늘 페이지예요'); return; }
      dir = UI.parseISO(t) > UI.parseISO(selected) ? 1 : -1;
      next = t;
    } else {
      dir = Number(step);
      next = UI.isoAdd(selected, dir);
    }
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const paper = host && host.querySelector('.pp');

    if (!paper || reduce) { selected = next; render(); return; }

    turning = true;
    paper.classList.add(dir > 0 ? 'pp-out-next' : 'pp-out-prev');
    setTimeout(function () {
      selected = next;
      render();
      const p2 = host.querySelector('.pp');
      if (p2) p2.classList.add(dir > 0 ? 'pp-in-next' : 'pp-in-prev');
      setTimeout(function () { turning = false; }, 60);
    }, 165);
  }

  function bindPaper() {
    const note = host.querySelector('#pp-note');
    if (note) {
      fitNote();
      note.addEventListener('input', function () {
        fitNote();
        clearTimeout(saveTimer);
        saveTimer = setTimeout(function () {
          Store.savePage(selected, note.value);
        }, 400);
      });
      note.addEventListener('blur', pinNote);
    }

    host.querySelectorAll('[data-step]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.dataset.step); });
    });

    const slot = host.querySelector('#pp-slot');
    if (slot) {
      let sx = 0, sy = 0, tracking = false, moved = false;
      slot.addEventListener('touchstart', function (e) {
        if (e.touches.length !== 1) return;
        sx = e.touches[0].clientX; sy = e.touches[0].clientY;
        tracking = true; moved = false;
      }, { passive: true });
      slot.addEventListener('touchmove', function (e) {
        if (!tracking) return;
        const dx = e.touches[0].clientX - sx;
        const dy = e.touches[0].clientY - sy;
        if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.3) {
          moved = true;
          if (e.cancelable) e.preventDefault();
        }
      }, { passive: false });
      slot.addEventListener('touchend', function (e) {
        if (!tracking) return;
        tracking = false;
        const t = e.changedTouches && e.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - sx;
        const dy = t.clientY - sy;
        if (moved && Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.3) {
          go(dx < 0 ? 1 : -1);
        }
      });
    }

    const add = host.querySelector('#pp-add');
    if (add) {
      add.addEventListener('submit', function (e) {
        e.preventDefault();
        const input = add.querySelector('input[name="text"]');
        const text = input.value.trim();
        if (!text) { input.focus(); return; }
        Store.add('schedule', { date: selected, text: text, done: false, star: false, time: '' });
        input.value = '';
        render();
      });
    }

    host.querySelectorAll('.pp-row').forEach(function (row) {
      row.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        const id = row.dataset.id;
        const item = Store.find('schedule', id);
        if (!item) return;
        if (btn.dataset.act === 'toggle') {
          Store.update('schedule', id, { done: !item.done });
          render();
        } else {
          openEditor(item);
        }
      });
    });

    if (window.App && App.setSubtitle) {
      const n = itemsOf(selected).filter(function (x) { return !x.done; }).length;
      const hasNote = !!(Store.pageOf(selected) && String(Store.pageOf(selected).body || '').trim());
      App.setSubtitle(UI.koDateFull(selected) + (n ? ' · 할 일 ' + n + '개' : '') + (hasNote ? ' · 메모 있음' : ''));
    }
  }

  /* ---------- 달력 ---------- */
  function calendarHTML() {
    const p = ym.split('-').map(Number);
    const y = p[0], m = p[1];
    const firstDown = new Date(y, m - 1, 1).getDay();
    const days = new Date(y, m, 0).getDate();
    const today = UI.todayISO();

    const bar = chipMode === 'bar';
    const maxChips = chipsPerDay();

    let cells = '';
    for (let i = 0; i < firstDown; i++) cells += '<div class="cal-cell empty"></div>';
    for (let d = 1; d <= days; d++) {
      const date = y + '-' + pad(m) + '-' + pad(d);
      const list = itemsOf(date);
      const undone = list.filter(function (x) { return !x.done; }).length;
      const starred = list.some(function (x) { return x.star; });
      const note = Store.pageOf(date);
      const hasNote = !!(note && String(note.body || '').trim());
      const cls = ['cal-cell'];
      if (date === today) cls.push('is-today');
      if (date === selected) cls.push('is-sel');

      let inner = '<span class="num">' + d + '</span>';
      if (bar) {
        cls.push('with-chips');
        const sorted = sortItems(list);
        const shown = sorted.slice(0, maxChips);
        const rest = sorted.length - shown.length;
        inner += '<span class="chips">' + shown.map(function (it) {
          const label = String(it.text || '').trim() || '(제목 없음)';
          return '<span class="cal-chip' + (it.done ? ' is-done' : '') + '" style="' + colorVars(it) + '" ' +
            'title="' + UI.esc((it.time ? it.time + ' · ' : '') + label) + '">' + UI.esc(label) + '</span>';
        }).join('') +
          (rest > 0 ? '<span class="cal-more" title="이 날 일정 모두 보기">+' + rest + '</span>' : '') +
          (hasNote ? '<span class="note-dot" aria-hidden="true"></span>' : '') +
        '</span>';
      } else {
        let dots = '';
        if (list.length) {
          dots = (starred ? '<i class="star"></i>' : '') + '<i class="' + (undone ? '' : 'done') + '"></i>';
        }
        if (hasNote) dots += '<i class="note"></i>';
        inner += '<span class="dots">' + dots + '</span>';
      }

      const aria = UI.koDate(date) + (list.length ? ' · 일정 ' + list.length + '개' : ' · 일정 없음') +
        (hasNote ? ' · 메모 있음' : '');
      cells += '<button type="button" class="' + cls.join(' ') + '" data-date="' + date + '" aria-label="' + UI.esc(aria) + '">' +
        inner + '</button>';
    }

    return '' +
      '<section class="cal' + (monthOpen ? '' : ' is-fold') + '">' +
        '<div class="cal-head">' +
          '<button type="button" class="cal-title" data-cal-fold aria-expanded="' + (monthOpen ? 'true' : 'false') + '" aria-label="월간 달력 ' + (monthOpen ? '접기' : '펼치기') + '">' +
            UI.koMonth(ym) + '<span class="cal-caret">' + (monthOpen ? '▾' : '▸') + '</span>' +
          '</button>' +
          '<div class="cal-nav">' +
            '<div class="cal-view-seg" role="group" aria-label="달력 보기 방식">' +
              '<button type="button" data-calview="bar" class="' + (chipMode === 'bar' ? 'is-on' : '') + '" aria-label="막대 보기" aria-pressed="' + (chipMode === 'bar') + '">▤</button>' +
              '<button type="button" data-calview="dot" class="' + (chipMode === 'dot' ? 'is-on' : '') + '" aria-label="점 보기" aria-pressed="' + (chipMode === 'dot') + '">•••</button>' +
            '</div>' +
            '<button type="button" data-nav="-1" aria-label="이전 달">' + ICON.left + '</button>' +
            '<button type="button" data-nav="1" aria-label="다음 달">' + ICON.right + '</button>' +
            '<button type="button" class="today-btn" data-nav="today">오늘</button>' +
          '</div>' +
        '</div>' +
        (monthOpen ?
          '<div class="cal-grid">' +
            ['일', '월', '화', '수', '목', '금', '토'].map(function (w, i) {
              return '<div class="cal-dow ' + (i === 0 ? 'sun' : i === 6 ? 'sat' : '') + '">' + w + '</div>';
            }).join('') +
            cells +
          '</div>' : '') +
      '</section>';
  }

  function sampleBanner() {
    const n = Store.sampleCount();
    if (!n) return '';
    return '<div class="sample-note"><span>예시 데이터예요. 지우고 직접 쓰셔도 돼요.</span>' +
      '<button type="button" data-act="clear-sample">샘플 지우기</button></div>';
  }

  function taskHTML(it) {
    const meta = [];
    if (it.time) meta.push('<span class="chip-time">' + UI.esc(it.time) + '</span>');
    if (it.star) meta.push('<span>중요</span>');
    return '' +
      '<div class="task has-accent ' + (it.done ? 'is-done ' : '') + (it.star ? 'is-important' : '') + '" data-id="' + it.id + '" style="' + colorVars(it) + '">' +
        '<i class="task-accent" aria-hidden="true"></i>' +
        '<button type="button" class="check" data-act="toggle" aria-label="완료 표시" aria-pressed="' + (it.done ? 'true' : 'false') + '">' + ICON.check + '</button>' +
        '<button type="button" class="task-main" data-act="edit">' +
          '<span class="task-text">' + UI.esc(it.text) + '</span>' +
          (meta.length ? '<span class="task-meta">' + meta.join('') + '</span>' : '') +
        '</button>' +
        '<button type="button" class="star ' + (it.star ? 'is-on' : '') + '" data-act="star" aria-label="중요 표시">' + ICON.star + '</button>' +
      '</div>';
  }

  /* ---------- 일간 타임라인 (구글 캘린더식) ---------- */
  // 색은 월간 달력 막대와 똑같이 colorVars()를 씁니다(직접 고른 색 → 자동 규칙 색).
  function cardHTML(it, opts) {
    const m = minutesOf(it);
    const showTime = !!(opts && opts.showTime && it.time) && (m == null || m % 60 !== 0);
    const meta = [];
    if (showTime) meta.push(UI.esc(it.time));
    if (it.star) meta.push('★');
    return '<div class="dv-card' + (it.done ? ' is-done' : '') + '" data-id="' + it.id + '" style="' + colorVars(it) + '">' +
      '<button type="button" class="dv-ck" data-act="toggle" aria-label="완료 표시" aria-pressed="' + (it.done ? 'true' : 'false') + '">' + ICON.check + '</button>' +
      '<button type="button" class="dv-card-main" data-act="edit" aria-label="' + UI.esc(it.text || '(제목 없음)') + ' 수정">' +
        '<span class="dv-ct">' + UI.esc(it.text || '(제목 없음)') + '</span>' +
        (meta.length ? '<span class="dv-cm">' + meta.join(' · ') + '</span>' : '') +
      '</button>' +
    '</div>';
  }

  function dayBarHTML() {
    const d = UI.parseISO(selected);
    const today = UI.todayISO();
    const rel = selected === today ? '오늘' : (selected === UI.isoAdd(today, 1) ? '내일' : (selected === UI.isoAdd(today, -1) ? '어제' : ''));
    const list = itemsOf(selected);
    const done = list.filter(function (x) { return x.done; }).length;
    const sub = [];
    if (rel) sub.push(rel);
    sub.push(list.length ? '일정 ' + list.length + '개' + (done ? ' · ' + done + '개 완료' : '') : '일정 없음');
    return '<div class="dv-bar" id="dv-bar">' +
      '<button type="button" class="dv-nav" data-day="-1" aria-label="이전 날">' + ICON.left + '</button>' +
      '<div class="dv-title">' +
        '<div class="dv-day">' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 <span>' + UI.WEEK[d.getDay()] + '요일</span></div>' +
        '<div class="dv-sub">' + sub.join(' · ') + '</div>' +
      '</div>' +
      '<button type="button" class="dv-nav" data-day="1" aria-label="다음 날">' + ICON.right + '</button>' +
      '<button type="button" class="dv-today" data-day="today">오늘</button>' +
      '<button type="button" class="dv-add" data-add="new" aria-label="할 일 추가">' + ICON.plus + '</button>' +
    '</div>';
  }

  function allDayHTML(list) {
    const cards = list.map(function (it) { return cardHTML(it, { showTime: true }); }).join('');
    return '<div class="dv-allday">' +
      '<div class="dv-ad-head">' +
        '<span>종일 · 시간 미지정</span>' +
        '<button type="button" class="dv-ad-add" data-add="none" aria-label="시간 없이 할 일 추가">' + ICON.plus + '</button>' +
      '</div>' +
      (cards ? '<div class="dv-ad-list">' + cards + '</div>'
             : '<button type="button" class="dv-ad-empty" data-add="none">시간을 비워 두면 이곳에 모여요 · 눌러서 추가</button>') +
    '</div>';
  }

  function timelineHTML(list) {
    const groups = [];
    const allday = [];
    for (let h = 0; h < 24; h++) groups.push([]);
    list.forEach(function (it) {
      const m = minutesOf(it);
      if (m == null) allday.push(it);
      else groups[Math.floor(m / 60)].push(it);
    });
    groups.forEach(function (g) {
      g.sort(function (a, b) {
        return (minutesOf(a) - minutesOf(b)) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      });
    });
    allday.sort(function (a, b) {
      if (!!a.done !== !!b.done) return a.done ? 1 : -1;
      if (!!a.star !== !!b.star) return a.star ? -1 : 1;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });

    let rows = '';
    for (let h = 0; h < 24; h++) {
      const g = groups[h];
      rows += '<div class="dv-row' + (g.length ? ' has-items' : '') + '" data-hour="' + h + '">' +
        '<button type="button" class="dv-time" data-hour="' + h + '" aria-label="' + timeLabel(h) + '에 할 일 추가">' + timeLabel(h) + '</button>' +
        '<div class="dv-slot" data-hour="' + h + '">' + g.map(function (it) { return cardHTML(it, { showTime: true }); }).join('') + '</div>' +
      '</div>';
    }

    return allDayHTML(allday) +
      '<div class="dv-grid" id="dv-grid">' + rows + '</div>' +
      '<p class="dv-hint">빈 시간 칸을 누르면 그 시간으로 바로 적을 수 있어요 · 좌우로 넘기면 하루씩 이동해요</p>';
  }

  function calendarViewHTML() {
    const list = sortItems(itemsOf(selected));
    return calendarHTML() +
      '<div class="day-view" id="day-view" data-date="' + selected + '">' + dayBarHTML() + timelineHTML(list) + '</div>';
  }

  /* ---------- 그리기 ---------- */
  function render() {
    if (!host) return;
    const today = UI.todayISO();
    let main = '';
    if (mode === 'paper') {
      ym = UI.ymOf(selected);
      main = paperHTML();
    } else {
      main = sampleBanner() + calendarViewHTML();
    }
    host.innerHTML = modeSwitchHTML() + searchHTML() + '<div class="sched-main" id="sched-main">' + main + '</div>';

    if (mode === 'paper') {
      bindPaper();
    } else {
      const list = sortItems(itemsOf(selected));
      if (window.App && App.setSubtitle) {
        App.setSubtitle(UI.koDate(selected) + (selected === today ? ' · 오늘' : '') + ' · 일정 ' + list.length + '개');
      }
      bindCalendarView(list);
    }

    host.querySelectorAll('[data-mode]').forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.dataset.mode); });
    });

    bindSearch();
    flashCard();
  }

  // 방금 저장한 일정이 타임라인 어디로 갔는지 잠깐 보여 줍니다.
  function flashCard() {
    if (!flashId) return;
    const el = host && host.querySelector('.dv-card[data-id="' + flashId + '"]');
    flashId = '';
    if (!el) return;
    el.classList.add('is-flash');
    try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
    setTimeout(function () { el.classList.remove('is-flash'); }, 1800);
  }

  /* ---------- 검색 ---------- */
  function norm(s) { return String(s == null ? '' : s).toLowerCase(); }

  function isoOfTs(ts) {
    const s = String(ts || '');
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : UI.todayISO();
  }

  function excerpt(text, needle, len) {
    const flat = String(text || '').replace(/\s+/g, ' ').trim();
    const i = flat.toLowerCase().indexOf(needle.toLowerCase());
    const max = len || 60;
    if (i < 0 || flat.length <= max) return flat.slice(0, max + 20) + (flat.length > max + 20 ? '…' : '');
    const start = Math.max(0, i - Math.floor((max - needle.length) / 2));
    return (start > 0 ? '…' : '') + flat.slice(start, start + max) + (start + max < flat.length ? '…' : '');
  }

  function highlight(text, needle) {
    const safe = UI.esc(text);
    const n = UI.esc(needle);
    if (!n) return safe;
    const re = new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    return safe.replace(re, function (m) { return '<mark>' + m + '</mark>'; });
  }

  function searchAll(q) {
    const needle = norm(q).trim();
    const rows = [];
    let lockedN = 0;

    Store.all('schedule').forEach(function (it) {
      if ((norm(it.text) + ' ' + norm(it.time) + ' ' + norm(it.memo)).indexOf(needle) >= 0) {
        rows.push({ kind: 'schedule', id: it.id, date: it.date, text: it.text || '', time: it.time || '', item: it, ts: norm(it.createdAt) });
      }
    });

    Store.all('page').forEach(function (p) {
      if (norm(p.body).indexOf(needle) >= 0) {
        rows.push({ kind: 'page', id: p.id, date: p.date, text: p.body || '', time: '', item: p, ts: norm(p.updatedAt) });
      }
    });

    const diaryLocked = !!(window.DiaryLock && DiaryLock.isLocked());
    Store.all('diary').forEach(function (d) {
      if ((norm(d.title) + ' ' + norm(d.body)).indexOf(needle) >= 0) {
        if (diaryLocked) { lockedN++; return; }
        rows.push({ kind: 'diary', id: d.id, date: d.date, text: (d.title ? d.title + ' · ' : '') + (d.body || ''), time: '', item: d, ts: norm(d.updatedAt) });
      }
    });

    Store.all('memo').forEach(function (m) {
      if (norm(m.text).indexOf(needle) >= 0) {
        rows.push({ kind: 'memo', id: m.id, date: isoOfTs(m.updatedAt || m.createdAt), text: m.text || '', time: '', item: m, ts: norm(m.updatedAt || m.createdAt) });
      }
    });

    rows.sort(function (a, b) {
      if (a.date !== b.date) return String(b.date).localeCompare(String(a.date));
      return String(b.ts).localeCompare(String(a.ts));
    });
    const total = rows.length;
    const LIMIT = 200;
    return { rows: total > LIMIT ? rows.slice(0, LIMIT) : rows, total: total, lockedN: lockedN };
  }

  function resultRowHTML(r, needle) {
    const label = { schedule: '일정', page: '다이어리', diary: '일기', memo: '메모' }[r.kind] || '';
    const marker = r.kind === 'schedule'
      ? '<i class="sr-bar" style="' + colorVars(r.item) + '" aria-hidden="true"></i>'
      : '<i class="sr-ico" aria-hidden="true">' + ({ page: '✍️', diary: '📖', memo: '🗒️' }[r.kind] || '•') + '</i>';
    const meta = (r.time ? UI.esc(r.time) + ' · ' : '') + label + (r.item && r.item.done ? ' · 완료' : '') +
      (r.kind === 'memo' ? ' · ' + UI.relTime(r.item.updatedAt || r.item.createdAt) : '');
    return '<button type="button" class="sr-row" data-kind="' + r.kind + '" data-id="' + r.id + '" data-date="' + r.date + '">' +
      marker +
      '<span class="sr-main"><span class="sr-title">' + highlight(excerpt(r.text, needle, 64), needle) + '</span>' +
      '<span class="sr-meta">' + meta + '</span></span>' +
      '<span class="sr-go" aria-hidden="true">›</span>' +
    '</button>';
  }

  function resultsHTML(res, needle) {
    let html = '<div class="search-meta">‘<b>' + UI.esc(needle) + '</b>’ <span class="n">' + (res.total || res.rows.length) + '건</span> · 최신순</div>';
    if (res.lockedN) {
      html += '<div class="search-locked">🔒 잠긴 일기 ' + res.lockedN + '건은 잠금을 풀어야 찾을 수 있어요.</div>';
    }
    if (!res.rows.length) {
      return html + '<div class="search-empty">‘' + UI.esc(needle) + '’가 들어간 기록을 찾지 못했어요.<br>낱말을 줄여서 다시 찾아보세요.</div>';
    }
    let last = '';
    res.rows.forEach(function (r) {
      if (r.date !== last) {
        last = r.date;
        html += '<div class="sr-date"><span>' + UI.parseISO(r.date).getFullYear() + '</span>' + UI.koDate(r.date) + '</div>';
      }
      html += resultRowHTML(r, needle);
    });
    if (res.total > res.rows.length) {
      html += '<div class="search-empty">' + res.total + '건 중 최근 ' + res.rows.length + '건만 보여 드려요.<br>낱말을 더 넣어 좁혀 보세요.</div>';
    }
    return html;
  }

  function paintSearch(q) {
    const panel = host && host.querySelector('#search-panel');
    const clear = host && host.querySelector('#sb-clear');
    if (!panel) return;
    const needle = String(q || '').trim();
    if (clear) clear.hidden = !needle;
    host.classList.toggle('is-searching', !!needle);
    if (!needle) {
      panel.hidden = true;
      panel.innerHTML = '';
      return;
    }
    panel.hidden = false;
    panel.innerHTML = resultsHTML(searchAll(needle), needle);
  }

  function openResult(kind, id, date) {
    if (kind === 'schedule') {
      selected = date;
      ym = UI.ymOf(date);
      mode = 'calendar';
      try { localStorage.setItem('myDiaryApp.scheduleMode', mode); } catch (e) {}
      query = '';
      render();
      scrollToDayView();
      const bar = host.querySelector('#dv-bar');
      if (bar) {
        bar.classList.add('is-flash');
        setTimeout(function () { bar.classList.remove('is-flash'); }, 1600);
      }
    } else if (kind === 'page') {
      selected = date;
      ym = UI.ymOf(date);
      mode = 'paper';
      try { localStorage.setItem('myDiaryApp.scheduleMode', mode); } catch (e) {}
      query = '';
      render();
      window.scrollTo(0, 0);
    } else if (kind === 'diary') {
      if (Tabs.diary && Tabs.diary.openDate) Tabs.diary.openDate(date);
      query = '';
      if (window.App) App.go('diary');
    } else if (kind === 'memo') {
      const m = Store.find('memo', id);
      if (!m) return;
      UI.openSheet({
        title: '메모',
        subtitle: UI.relTime(m.updatedAt || m.createdAt) + '에 고침',
        body: '<div class="memo-full">' + UI.esc(m.text).replace(/\n/g, '<br>') + '</div>',
        buttons: [
          { label: '메모 탭에서 보기', kind: 'primary', onClick: function () { if (window.App) App.go('memo'); } },
          { label: '닫기', kind: 'ghost' }
        ]
      });
    }
  }

  function bindSearch() {
    const form = host.querySelector('#sched-search');
    const input = host.querySelector('#sched-q');
    const clear = host.querySelector('#sb-clear');
    const panel = host.querySelector('#search-panel');
    if (!form || !input) return;

    input.addEventListener('input', function () {
      query = input.value;
      paintSearch(query);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        input.value = '';
        query = '';
        paintSearch('');
      }
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      input.blur();
    });
    if (clear) {
      clear.addEventListener('click', function () {
        input.value = '';
        query = '';
        paintSearch('');
        input.focus();
      });
    }
    if (panel) {
      panel.addEventListener('click', function (e) {
        const row = e.target.closest('.sr-row');
        if (row) openResult(row.dataset.kind, row.dataset.id, row.dataset.date);
      });
    }
    paintSearch(query);
  }

  function bindCalendarView(list) {
    const cal = host.querySelector('.cal');
    if (cal) {
      cal.addEventListener('click', function (e) {
        const fold = e.target.closest('[data-cal-fold]');
        if (fold) { setMonthOpen(!monthOpen); return; }
        const view = e.target.closest('[data-calview]');
        if (view) { setChipMode(view.dataset.calview); return; }
        const nav = e.target.closest('[data-nav]');
        if (nav) {
          const v = nav.dataset.nav;
          if (v === 'today') {
            ym = UI.ymOf(UI.todayISO());
            selected = UI.todayISO();
          } else {
            ym = UI.monthShift(ym, Number(v));
            const today = UI.todayISO();
            selected = UI.ymOf(today) === ym ? today : ym + '-01';
          }
          render();
          return;
        }
        const cell = e.target.closest('[data-date]');
        if (cell) {
          selected = cell.dataset.date;
          render();
          scrollToDayView();
        }
      });
    }

    bindDayView();

    const sampleBtn = host.querySelector('[data-act="clear-sample"]');
    if (sampleBtn) {
      sampleBtn.addEventListener('click', function () {
        const n = Store.sampleCount();
        UI.confirmDialog({
          title: '샘플 데이터를 지울까요?',
          message: '예시로 넣어 둔 ' + n + '개만 지우고, 직접 입력한 내용은 그대로 남겨요.',
          confirmLabel: '지우기',
          danger: true,
          onConfirm: function () {
            Store.clearSamples();
            UI.toast('샘플 데이터를 지웠어요');
            render();
          }
        });
      });
    }
  }

  /* ---------- 일간 보기: 접기·하루 넘기기·빈 칸 추가 ---------- */
  function setMonthOpen(open) {
    monthOpen = !!open;
    try { localStorage.setItem('myDiaryApp.calMonthOpen', monthOpen ? '1' : '0'); } catch (e) {}
    render();
  }

  // 달력(또는 한 달 위)이 위로 올라가고 일간 타임라인이 화면에 들어오게 합니다.
  function scrollToDayView() {
    const el = host && host.querySelector('#day-view');
    if (!el) return;
    const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 74);
    try { window.scrollTo({ top: top, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, top); }
  }

  function dayGo(step) {
    if (dayTurning) return;
    let dir = 1, next;
    if (step === 'today') {
      const t = UI.todayISO();
      if (selected === t) { UI.toast('오늘 날짜예요'); return; }
      dir = UI.parseISO(t) > UI.parseISO(selected) ? 1 : -1;
      next = t;
    } else {
      dir = Number(step) < 0 ? -1 : 1;
      next = UI.isoAdd(selected, dir);
    }
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dv = host && host.querySelector('#day-view');
    const prevTop = dv ? dv.getBoundingClientRect().top : null;
    const apply = function () {
      selected = next;
      ym = UI.ymOf(next);      // 달이 바뀌면 위 달력·월 표시도 같이 따라갑니다
      render();
      const v2 = host && host.querySelector('#day-view');
      // 달력 줄 수가 달라져도 보고 있던 일간 화면이 같은 자리에 있게 합니다.
      if (v2 && prevTop != null && prevTop < window.innerHeight) {
        const diff = v2.getBoundingClientRect().top - prevTop;
        if (Math.abs(diff) > 1) window.scrollBy(0, diff);
      }
      if (v2 && !reduce) {
        v2.classList.add(dir > 0 ? 'dv-in-next' : 'dv-in-prev');
        setTimeout(function () { v2.classList.remove('dv-in-next', 'dv-in-prev'); }, 220);
      }
      dayTurning = false;
    };
    if (!dv || reduce) { apply(); return; }
    dayTurning = true;
    dv.classList.add(dir > 0 ? 'dv-out-next' : 'dv-out-prev');
    setTimeout(apply, 125);
  }

  function bindDayView() {
    const dv = host.querySelector('#day-view');
    if (!dv) return;

    dv.addEventListener('click', function (e) {
      if (Date.now() - swipedAt < 450) return;   // 넘기는 동작 끝의 클릭은 무시
      const nav = e.target.closest('[data-day]');
      if (nav) { dayGo(nav.dataset.day); return; }
      if (e.target.closest('[data-add]')) { openEditor(null, { date: selected, time: '' }); return; }

      const card = e.target.closest('.dv-card');
      if (card) {
        const id = card.dataset.id;
        const item = Store.find('schedule', id);
        if (!item) return;
        const actEl = e.target.closest('[data-act]');
        if (actEl && actEl.dataset.act === 'toggle') {
          Store.update('schedule', id, { done: !item.done });
          render();
        } else if (!actEl || actEl.dataset.act === 'edit') {
          openEditor(item);
        }
        return;
      }

      const slot = e.target.closest('[data-hour]');
      if (slot) {
        const h = Math.max(0, Math.min(23, Number(slot.dataset.hour)));
        openEditor(null, { date: selected, time: pad(h) + ':00' });
      }
    });

    // 좌우로 넘겨 하루씩 (종이 다이어리와 같은 방식, 세로 스크롤은 그대로)
    let sx = 0, sy = 0, tracking = false, moved = false;
    dv.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { tracking = false; return; }
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      tracking = true; moved = false;
    }, { passive: true });
    dv.addEventListener('touchmove', function (e) {
      if (!tracking) return;
      const dx = e.touches[0].clientX - sx;
      const dy = e.touches[0].clientY - sy;
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        moved = true;
        if (e.cancelable) e.preventDefault();
      }
    }, { passive: false });
    const endSwipe = function (e) {
      if (!tracking) return;
      tracking = false;
      const t = e.changedTouches && e.changedTouches[0];
      if (!t || !moved) return;
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        swipedAt = Date.now();      // 넘긴 손가락이 카드 클릭으로 이어지지 않게
        dayGo(dx < 0 ? 1 : -1);
      }
    };
    dv.addEventListener('touchend', endSwipe);
    dv.addEventListener('touchcancel', function () { tracking = false; });
  }

  /* ---------- 할 일 수정 시트 ---------- */
  function openEditor(item, preset) {
    const isNew = !item;
    preset = preset || {};
    const initDate = isNew ? (preset.date || selected) : item.date;
    const initTime = String(isNew ? (preset.time == null ? '' : preset.time) : (item.time || ''));
    let star = isNew ? false : !!item.star;
    let picked = isNew ? '' : String(item.color || '');
    const autoColor = colorOf({ text: (isNew ? '' : item.text) || '', color: '' });

    // 색을 고른 상태면 ‘할 일’ 입력칸 바탕색도 그 색으로—진한 색이면 흰 글자, 안 고르면 흰색(default)
    function pickedPalette() {
      if (!picked) return null;
      if (PALETTE[picked]) return { bg: PALETTE[picked].bg, fg: PALETTE[picked].fg };
      if (/^#[0-9a-f]{6}$/i.test(picked)) return { bg: picked, fg: hexFg(picked) };
      return null;
    }

    function paintTextInput(input) {
      if (!input) return;
      const pal = pickedPalette();
      input.classList.toggle('is-colored', !!pal);
      if (!pal) {
        ['--cb', '--cf', '--task-border', '--task-ring', '--task-ph'].forEach(function (p) {
          input.style.removeProperty(p);
        });
        return;
      }
      const dark = String(pal.fg).toUpperCase() === '#FFFFFF';
      input.style.setProperty('--cb', pal.bg);
      input.style.setProperty('--cf', pal.fg);
      input.style.setProperty('--task-border', dark ? 'rgba(255,255,255,.42)' : 'rgba(59,48,38,.16)');
      input.style.setProperty('--task-ring', dark ? 'rgba(31,26,21,.20)' : 'rgba(194,70,27,.20)');
      input.style.setProperty('--task-ph', dark ? 'rgba(255,255,255,.78)' : 'rgba(59,48,38,.55)');
    }

    const swatches = PALETTE_ORDER.map(function (k) {
      return '<button type="button" class="cp-dot' + (picked === k ? ' is-on' : '') + '" data-color="' + k + '" ' +
        'style="--cb:' + PALETTE[k].bg + ';--cf:' + PALETTE[k].fg + '" aria-label="' + (PALETTE_LABEL[k] || k) + '"></button>';
    }).join('');

    const hourChips = [];
    for (let h = 0; h < 24; h++) {
      hourChips.push('<button type="button" data-time="' + pad(h) + ':00">' + h + '시</button>');
    }

    const body = '' +
      '<div class="field"><label>할 일</label>' +
        '<input class="input task-color-input" name="text" type="text" maxlength="200" placeholder="예: 책 읽기 30분" value="' + UI.esc(isNew ? '' : item.text) + '">' +
      '</div>' +
      '<div class="field"><label>날짜</label>' +
        '<input class="input" name="date" type="date" value="' + UI.esc(initDate) + '">' +
      '</div>' +
      '<div class="field"><label>시간 (타임라인 위치)</label>' +
        '<input class="input" id="time-input" name="time" type="text" maxlength="20" placeholder="예: 02:00 — 비워 두면 종일 칸" value="' + UI.esc(initTime) + '">' +
        '<div class="time-quick" id="time-quick">' +
          '<button type="button" data-time="">종일</button>' + hourChips.join('') +
        '</div>' +
        '<div class="time-hint" id="time-hint"></div>' +
        '<div class="helper">시간을 적으면 그 시간 줄에 놓여요. 비우거나 ‘3번’처럼 적으면 위쪽 ‘종일·시간 미지정’ 칸에 모입니다.</div>' +
      '</div>' +
      '<div class="field"><label>달력 막대 색 (선택)</label>' +
        '<div class="color-pick" id="color-pick">' +
          '<button type="button" class="cp-auto' + (picked ? '' : ' is-on') + '" data-color="" style="--cb:' + autoColor.bg + ';--cf:' + autoColor.fg + '">기본</button>' +
          '<div class="cp-grid">' + swatches + '</div>' +
        '</div>' +
        '<div class="helper">고른 색은 위 ‘할 일’ 칸 바탕색에도 그대로 보여요. ‘기본’이면 흰색이에요. 생일은 노랑, 생리는 진한 초록, 아이는 연한 초록, 병원·치과는 주황, 납부·이체는 보라, 그 외는 기본 베이지로 표시돼요. 색은 연한 톤·진한 톤 중에 고를 수 있어요.</div>' +
      '</div>' +
      '<div class="field"><button type="button" class="pin-toggle ' + (star ? 'is-on' : '') + '" id="star-toggle">' +
        '<span class="sw"></span>중요하게 표시 (★)</button></div>';

    const buttons = [
      { label: isNew ? '추가' : '저장', kind: 'primary', submit: true, onClick: function (form) {
          const text = form.querySelector('input[name="text"]').value.trim();
          const date = form.querySelector('input[name="date"]').value || selected;
          const time = form.querySelector('input[name="time"]').value.trim();
          if (!text) {
            form.querySelector('input[name="text"]').focus();
            UI.toast('할 일을 적어 주세요');
            return false;
          }
          if (isNew) {
            const created = Store.add('schedule', { date: date, text: text, time: time, star: star, done: false, color: picked });
            flashId = created ? created.id : '';
          } else {
            Store.update('schedule', item.id, { date: date, text: text, time: time, star: star, color: picked });
            flashId = item.id;
          }
          selected = date;
          ym = UI.ymOf(date);
          render();
          UI.toast(isNew ? '할 일을 추가했어요' : '저장했어요');
        } },
      { label: '취소', kind: 'ghost' }
    ];
    if (!isNew) {
      buttons.splice(1, 0, { label: '삭제', kind: 'danger', keepOpen: true, onClick: function (form, closeSheet) {
        closeSheet();
        UI.confirmDialog({
          title: '할 일을 삭제할까요?',
          message: '“' + item.text + '” 을(를) 지웁니다. 되돌릴 수 없어요.',
          confirmLabel: '삭제',
          danger: true,
          onConfirm: function () {
            Store.remove('schedule', item.id);
            render();
            UI.toast('삭제했어요');
          }
        });
      } });
    }

    UI.openSheet({
      title: isNew ? '할 일 추가' : '할 일 수정',
      body: body,
      buttons: buttons,
      noFocus: !isNew,
      onMount: function (form) {
        const textInput = form.querySelector('input[name="text"]');
        paintTextInput(textInput);

        // 시간 입력 + 빠른 시간 버튼: 지금 적은 시간이 타임라인 어디에 놓이는지 바로 보여 줍니다.
        const timeInput = form.querySelector('#time-input');
        const hint = form.querySelector('#time-hint');
        const quick = form.querySelector('#time-quick');
        function paintTime() {
          const val = timeInput ? timeInput.value.trim() : '';
          if (quick) {
            quick.querySelectorAll('[data-time]').forEach(function (b) {
              b.classList.toggle('is-on', (b.dataset.time || '') === val);
            });
          }
          if (!hint) return;
          const m = parseTime(val);
          if (m == null) {
            hint.textContent = val ? '시간으로 읽지 않아 ‘종일·시간 미지정’ 칸에 놓여요' : '‘종일·시간 미지정’ 칸에 놓여요';
          } else {
            const mm = m % 60;
            hint.textContent = '→ ' + timeLabel(Math.floor(m / 60)) + (mm ? ' ' + mm + '분' : '') + ' 줄에 놓여요';
          }
        }
        if (timeInput) {
          timeInput.addEventListener('input', paintTime);
          paintTime();
        }
        if (quick && timeInput) {
          quick.addEventListener('click', function (e) {
            const b = e.target.closest('[data-time]');
            if (!b) return;
            timeInput.value = b.dataset.time || '';
            paintTime();
          });
        }

        const toggle = form.querySelector('#star-toggle');
        if (toggle) {
          toggle.addEventListener('click', function () {
            star = !star;
            toggle.classList.toggle('is-on', star);
          });
        }
        const pick = form.querySelector('#color-pick');
        if (pick) {
          pick.addEventListener('click', function (e) {
            const b = e.target.closest('[data-color]');
            if (!b) return;
            picked = b.dataset.color || '';
            pick.querySelectorAll('[data-color]').forEach(function (x) {
              x.classList.toggle('is-on', (x.dataset.color || '') === picked);
            });
            paintTextInput(textInput);
          });
        }
      }
    });
  }

  /* ---------- 탭 생명주기 ---------- */
  function onEnter() {
    if (!host) return;
    const today = UI.todayISO();
    if (UI.ymOf(selected) !== UI.ymOf(today)) selected = today;
    ym = UI.ymOf(selected);
    query = '';
  }

  // 창 너비가 바뀌면(폰 가로/태블릿) 하루에 보이는 막대 수를 다시 셉니다.
  // 주의: 폰에서 일기 입력칸을 누르면 키보드가 올라오며 resize가 오는데,
  // 이때 다시 그리면 보고 있던 화면이 달력으로 덮여 버립니다.
  // 그래서 (1) 일정 탭이 아닐 때는 아무 것도 하지 않고, (2) 실제로 너비가 바뀌었을 때만 다시 그립니다.
  window.addEventListener('resize', function () {
    const width = window.innerWidth;
    if (width === lastWidth) return;   // 높이만 바뀐 경우(키보드)는 넘어갑니다.
    lastWidth = width;
    if (!host) return;
    if (window.App && App.active !== 'schedule') return;
    if (mode !== 'calendar' || chipMode !== 'bar') return;
    if (document.activeElement && document.activeElement.id === 'sched-q') return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { render(); }, 220);
  });

  document.addEventListener('keydown', function (e) {
    if (!host) return;
    if (window.App && App.active !== 'schedule') return;
    if (document.querySelector('#sheet-root.is-open')) return;
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') { if (mode === 'paper') go(-1); else dayGo(-1); }
    if (e.key === 'ArrowRight') { if (mode === 'paper') go(1); else dayGo(1); }
  });

  T.schedule = {
    id: 'schedule',
    label: '일정',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="5" width="17.6" height="15.6" rx="3.6"/><path d="M8 3.4v3.4M16 3.4v3.4M3.2 10h17.6"/><circle cx="8.4" cy="14" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="14" r="1" fill="currentColor" stroke="none"/><circle cx="15.6" cy="14" r="1" fill="currentColor" stroke="none"/></svg>',
    title: '일정',
    render: function (root) {
      host = root;
      onEnter();
      render();
    },
    onLeave: function () {
      if (mode === 'paper') pinNote();
    }
  };
})();
