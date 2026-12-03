/* =========================================================
   lock.js — 일기·꿈 잠금 (4자리 PIN + 지문/생체인증)
   · PIN 확인은 store.js에 해시로 저장합니다. 일기와 꿈은 같은 비밀번호를 씁니다.
   · 잠금을 켜고 끄는 스위치는 탭마다 따로입니다(settings.diaryLock / settings.dreamLock).
   · 지문은 WebAuthn(platform authenticator)으로 등록·확인합니다.
   · 이 잠금은 화면을 가리는 잠금이라, 기기에 저장된 내용 자체를
     암호화하지는 않습니다.
   ========================================================= */
window.DiaryLock = (function () {
  'use strict';

  const AUTO_LOCK_MS = 3 * 60 * 1000; // 다른 앱에 다녀온 시간이 3분을 넘으면 다시 잠급니다.

  let unlocked = false;   // 이번에 앱을 연 동안 풀어 둔 상태(일기·꿈 함께)
  let hiddenAt = 0;
  let busy = false;
  let fpChecked = false;  // 이 기기에서 지문을 쓸 수 있는지 한 번만 확인
  let fpUsable = false;

  function cfg() { return Store.diaryLock(); }
  function pinReady() {
    return !!(window.Store && typeof Store.pinReady === 'function' ? Store.pinReady() : (cfg().hash && cfg().salt));
  }

  /* 잠금이 켜져 있는지 — scope: 'diary'(기본) 또는 'dream' */
  function enabled(scope) {
    if (scope === 'dream') return !!(window.Store && Store.dreamLockReady && Store.dreamLockReady());
    return !!(window.Store && Store.lockReady && Store.lockReady());
  }
  function anyEnabled() { return enabled('diary') || enabled('dream'); }
  function isLocked(scope) { return enabled(scope) && !unlocked; }
  function isAnyLocked() { return anyEnabled() && !unlocked; }
  function unlock() { unlocked = true; }
  function lock() { unlocked = false; }

  function hasFingerprint() {
    const c = cfg();
    return !!(c.webauthn && c.webauthn.id);
  }

  /* ---------- WebAuthn 도우미 ---------- */
  function supported() {
    return !!(window.PublicKeyCredential && navigator.credentials &&
      typeof navigator.credentials.create === 'function' &&
      typeof navigator.credentials.get === 'function');
  }

  function platformAvailable() {
    return new Promise(function (resolve) {
      if (!supported() || typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') {
        resolve(false);
        return;
      }
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        .then(function (ok) { resolve(!!ok); })
        .catch(function () { resolve(false); });
    });
  }

  function b64url(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function unb64url(str) {
    const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
    const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
    const bin = atob(s + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function randomBytes(n) {
    const a = new Uint8Array(n);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
    else for (let i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256);
    return a;
  }

  function reasonOf(err) {
    const name = err && err.name ? err.name : '';
    if (name === 'NotAllowedError') return '취소했거나 시간이 지났어요. PIN으로 열어 주세요.';
    if (name === 'InvalidStateError') return '이 기기에 이미 지문이 등록되어 있어요.';
    if (name === 'SecurityError') return '이 주소에서는 지문을 쓸 수 없어요(https 주소에서 열어 주세요).';
    if (name === 'NotSupportedError') return '이 기기에서는 지문 인증을 쓸 수 없어요.';
    return '지문 인증을 하지 못했어요. PIN으로 열어 주세요.';
  }

  /* 지문 등록 — 반드시 사용자가 누른 직후(같은 클릭 안에서) 호출하세요. */
  function registerFingerprint() {
    if (!supported()) {
      return Promise.resolve({ ok: false, message: '이 브라우저에서는 지문 인증을 쓸 수 없어요. PIN으로 여실 수 있어요.' });
    }
    const userHandle = randomBytes(16);
    return navigator.credentials.create({
      publicKey: {
        challenge: randomBytes(32),
        rp: { name: '나의 다이어리', id: location.hostname },
        user: { id: userHandle, name: 'diary-user', displayName: '나의 다이어리' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred'
        },
        timeout: 60000,
        attestation: 'none'
      }
    }).then(function (cred) {
      if (!cred || !cred.rawId) return { ok: false, message: '지문을 등록하지 못했어요.' };
      const id = b64url(cred.rawId);
      Store.setDiaryWebauthn({ id: id });
      return { ok: true, id: id };
    }).catch(function (err) {
      return { ok: false, message: reasonOf(err) };
    });
  }

  /* 지문으로 열기 — 일기·꿈 같은 지문을 씁니다. */
  function unlockWithFingerprint() {
    const c = cfg();
    if (!c.webauthn || !c.webauthn.id) {
      return Promise.resolve({ ok: false, message: '등록된 지문이 없어요.' });
    }
    if (!supported()) {
      return Promise.resolve({ ok: false, message: '이 브라우저에서는 지문 인증을 쓸 수 없어요. PIN으로 열어 주세요.' });
    }
    if (busy) return Promise.resolve({ ok: false, message: '' });
    busy = true;
    return navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        rpId: location.hostname,
        allowCredentials: [{ type: 'public-key', id: unb64url(c.webauthn.id) }],
        userVerification: 'required',
        timeout: 60000
      }
    }).then(function (assertion) {
      busy = false;
      if (!assertion) return { ok: false, message: '지문을 확인하지 못했어요. PIN으로 열어 주세요.' };
      unlocked = true;
      return { ok: true };
    }).catch(function (err) {
      busy = false;
      return { ok: false, message: reasonOf(err) };
    });
  }

  /* ---------- 잠금 화면 (일기·꿈이 같은 화면을 씁니다) ---------- */
  function screenHTML(opts) {
    const o = opts || {};
    return '' +
      '<div class="lock-screen">' +
        '<div class="lock-badge" aria-hidden="true">' + (o.badge || '🔒') + '</div>' +
        '<h2 class="lock-title">' + UI.esc(o.title || '일기 잠금') + '</h2>' +
        '<p class="lock-msg" id="lock-msg">' + UI.esc(o.msg || '4자리 비밀번호를 눌러 주세요') + '</p>' +
        '<div class="pin-dots" id="pin-dots" aria-label="비밀번호 4자리">' +
          '<i></i><i></i><i></i><i></i>' +
        '</div>' +
        '<button type="button" class="btn-finger" id="finger-btn" hidden>👆 지문으로 열기</button>' +
        '<div class="keypad" id="keypad">' +
          ['1','2','3','4','5','6','7','8','9'].map(function (n) {
            return '<button type="button" class="key" data-key="' + n + '">' + n + '</button>';
          }).join('') +
          '<button type="button" class="key key-blank" data-key="blank" aria-hidden="true" tabindex="-1"></button>' +
          '<button type="button" class="key" data-key="0">0</button>' +
          '<button type="button" class="key key-del" data-key="del" aria-label="한 자리 지우기">⌫</button>' +
        '</div>' +
        '<p class="lock-foot">' + (o.foot || '지문을 등록해 두면 지문으로도 열 수 있어요.<br>비밀번호를 잊으면 열 수 없으니 꼭 기억해 주세요.') + '</p>' +
      '</div>';
  }

  /* 잠금 화면의 숫자판·지문 버튼을 연결합니다.
     opts: { scope: 'diary'|'dream', tab: 탭 id, okToast, onUnlocked } */
  function bind(host, opts) {
    const o = opts || {};
    const scope = o.scope === 'dream' ? 'dream' : 'diary';
    const tabId = o.tab || scope;
    let buf = '';
    let alive = true;

    function q(sel) { return host ? host.querySelector(sel) : null; }

    function paintDots() {
      const dots = host && host.querySelectorAll('#pin-dots i');
      if (!dots) return;
      dots.forEach(function (d, i) { d.classList.toggle('is-on', i < buf.length); });
    }

    function msg(text, bad) {
      const m = q('#lock-msg');
      if (!m) return;
      m.textContent = text;
      m.classList.toggle('is-bad', !!bad);
    }

    function shake() {
      const box = q('.pin-dots');
      if (!box) return;
      box.classList.remove('shake');
      void box.offsetWidth;
      box.classList.add('shake');
    }

    function done() {
      buf = '';
      unlocked = true;
      UI.toast(o.okToast || '잠금을 풀었어요');
      if (typeof o.onUnlocked === 'function') o.onUnlocked();
    }

    function press(k) {
      if (!alive || k === 'blank') return;
      if (k === 'del') {
        buf = buf.slice(0, -1);
        paintDots();
        msg(o.msg || '4자리 비밀번호를 눌러 주세요', false);
        return;
      }
      if (buf.length >= 4) return;
      buf += k;
      paintDots();
      if (buf.length === 4) {
        const pin = buf;
        setTimeout(function () {
          if (!alive) return;
          if (Store.checkDiaryPin(pin)) {
            done();
          } else {
            buf = '';
            paintDots();
            shake();
            msg('비밀번호가 맞지 않아요. 다시 눌러 주세요.', true);
          }
        }, 130);
      }
    }

    host.querySelectorAll('#keypad [data-key]').forEach(function (b) {
      b.addEventListener('click', function () { press(b.dataset.key); });
    });

    // 지문 버튼: 이 기기에서 쓸 수 있을 때만 보여 줍니다.
    const fb = q('#finger-btn');
    if (fb && hasFingerprint()) {
      if (fpChecked) {
        if (fpUsable) fb.hidden = false;
      } else {
        platformAvailable().then(function (ok) {
          fpChecked = true;
          fpUsable = ok;
          const b = q('#finger-btn');
          if (b) b.hidden = !ok;
        });
      }
      fb.addEventListener('click', function () {
        fb.disabled = true;
        unlockWithFingerprint().then(function (r) {
          const again = q('#finger-btn');
          if (again) again.disabled = false;
          if (r.ok) done();
          else if (r.message) msg(r.message, true);
        });
      });
    }

    function onKey(e) {
      if (!alive) return;
      if (window.App && App.active !== tabId) return;
      if (!isLocked(scope)) return;
      if (/^\d$/.test(e.key)) { press(e.key); return; }
      if (e.key === 'Backspace') { e.preventDefault(); press('del'); }
    }
    document.addEventListener('keydown', onKey);

    return {
      destroy: function () {
        alive = false;
        document.removeEventListener('keydown', onKey);
      }
    };
  }

  /* ---------- 앱을 떠나 있던 시간으로 다시 잠그기 ---------- */
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    if (hiddenAt && Date.now() - hiddenAt > AUTO_LOCK_MS) {
      unlocked = false;
      // 열려 있던 편집 창에는 잠그기 전 내용이 보이므로 함께 닫습니다.
      try {
        const sheet = document.getElementById('sheet-root');
        if (sheet && sheet.classList.contains('is-open') && window.UI && UI.closeSheet) UI.closeSheet();
      } catch (e) {}
      const tab = window.App ? App.active : '';
      if ((tab === 'diary' || tab === 'dream') && Tabs[tab] && Tabs[tab].refresh) {
        try { Tabs[tab].refresh(); } catch (e) {}
      }
    }
    hiddenAt = 0;
  });

  return {
    enabled: enabled,
    anyEnabled: anyEnabled,
    isLocked: isLocked,
    isAnyLocked: isAnyLocked,
    pinReady: pinReady,
    unlock: unlock,
    lock: lock,
    hasFingerprint: hasFingerprint,
    supported: supported,
    platformAvailable: platformAvailable,
    registerFingerprint: registerFingerprint,
    unlockWithFingerprint: unlockWithFingerprint,
    screenHTML: screenHTML,
    bind: bind,
    AUTO_LOCK_MS: AUTO_LOCK_MS
  };
})();
