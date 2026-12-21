/* BLS آنلاین برای EMDR — صفحه‌ی مراجع */
(function () {
  'use strict';
  var E = window.EMDR;
  var T = {
    fa: {
      docTitle: 'جلسه‌ی EMDR',
      title: 'آماده‌ی جلسه',
      body: 'این صفحه رو روی لپ‌تاپ یا تبلت باز کنید. تماس تصویری می‌تونه روی همین دستگاه یا روی گوشی‌تون باشه. اگه درمانگرتون گفت، هدفون بذارید.',
      join: 'ورود به جلسه',
      note: 'هر وقت خواستید مکث کنید، دکمه‌ی «توقف» پایین صفحه رو بزنید یا دستتون رو بالا بیارید.',
      waiting: 'منتظر درمانگر',
      connected: 'به درمانگر وصل شدید',
      reconnecting: 'در حال اتصال…',
      lost: 'ارتباط با درمانگر قطع شد و حرکت متوقف شد',
      stop: 'توقف',
      stopSent: 'به درمانگرتون خبر داده شد',
      left: 'چپ',
      right: 'راست',
      rotate: 'برای دید بهتر، گوشی رو افقی بگیرید',
      soundOnly: 'فقط صدا: می‌تونید چشم‌هاتون رو ببندید',
      tap: 'با هر نور، همون سمت بدنتون رو آروم ضربه بزنید',
      badLink: 'این لینک کامل نیست. لینک رو دوباره از درمانگرتون بگیرید.',
      fs: 'تمام‌صفحه',
      audioOff: 'صدا خاموشه؛ یک بار صفحه رو لمس کنید'
    },
    en: {
      docTitle: 'EMDR session',
      title: 'Ready for your session',
      body: 'Open this page on a laptop or tablet. Your video call can stay on this device or on your phone. Put on headphones if your therapist asks you to.',
      join: 'Join session',
      note: 'To pause at any time, tap “Stop” at the bottom of the screen or raise your hand.',
      waiting: 'Waiting for your therapist',
      connected: 'Connected to your therapist',
      reconnecting: 'Connecting…',
      lost: 'The connection was lost, so the movement has stopped',
      stop: 'Stop',
      stopSent: 'Your therapist has been notified',
      left: 'Left',
      right: 'Right',
      rotate: 'Turn your phone sideways for a better view',
      soundOnly: 'Sound only: you can close your eyes',
      tap: 'With each light, gently tap the same side of your body',
      badLink: 'This link is incomplete. Please ask your therapist for the link again.',
      fs: 'Full screen',
      audioOff: 'Sound is off. Tap the screen once.'
    },
    de: {
      docTitle: 'EMDR-Sitzung',
      title: 'Bereit für die Sitzung',
      body: 'Öffnen Sie diese Seite auf einem Laptop oder Tablet. Der Videoanruf kann auf diesem Gerät oder auf Ihrem Handy laufen. Setzen Sie Kopfhörer auf, wenn Ihre Therapeutin oder Ihr Therapeut Sie darum bittet.',
      join: 'Sitzung beitreten',
      note: 'Zum Pausieren tippen Sie jederzeit unten auf „Stopp“ oder heben Sie die Hand.',
      waiting: 'Warten auf Ihre Therapeutin oder Ihren Therapeuten',
      connected: 'Verbunden',
      reconnecting: 'Verbindung wird hergestellt …',
      lost: 'Die Verbindung wurde unterbrochen, die Bewegung ist angehalten',
      stop: 'Stopp',
      stopSent: 'Ihre Therapeutin oder Ihr Therapeut wurde benachrichtigt',
      left: 'Links',
      right: 'Rechts',
      rotate: 'Drehen Sie Ihr Handy quer, um besser zu sehen',
      soundOnly: 'Nur Ton: Sie können die Augen schließen',
      tap: 'Klopfen Sie bei jedem Licht sanft auf dieselbe Körperseite',
      badLink: 'Dieser Link ist unvollständig. Bitte fragen Sie noch einmal nach dem Link.',
      fs: 'Vollbild',
      audioOff: 'Der Ton ist aus. Tippen Sie einmal auf den Bildschirm.'
    }
  };

  var el = function (id) { return document.getElementById(id); };
  var hash = E.readHash();
  var sid = hash.s;
  var lang = T[hash.l] ? hash.l : 'fa';
  var statusKey = '';
  var statusTimer = null;
  var hintKey = '';
  var hintTimer = null;
  function t(k) { return (T[lang] && T[lang][k]) || T.fa[k] || ''; }

  function setStatus(k, sticky) {
    if (k === statusKey && sticky) return;
    statusKey = k;
    var s = el('status');
    s.textContent = k ? t(k) : '';
    s.classList.remove('fade');
    clearTimeout(statusTimer);
    if (!sticky) statusTimer = setTimeout(function () { s.classList.add('fade'); }, 4000);
  }
  function applyLang(l) {
    lang = T[l] ? l : 'fa';
    var root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'fa' ? 'rtl' : 'ltr';
    document.title = t('docTitle');
    el('jTitle').textContent = t('title');
    el('jBody').textContent = sid && sid.length >= 8 ? t('body') : t('badLink');
    el('joinBtn').textContent = t('join');
    el('jNote').textContent = t('note');
    el('stopTxt').textContent = t('stop');
    el('fsBtn').setAttribute('aria-label', t('fs'));
    el('fsBtn').title = t('fs');
    el('lrL').textContent = t('left');
    el('lrR').textContent = t('right');
    el('rotate').textContent = t('rotate');
    if (statusKey) el('status').textContent = t(statusKey);
    if (hintKey) el('hint').textContent = t(hintKey);
  }
  applyLang(lang);

  if (!sid || sid.length < 8) {
    el('joinBtn').hidden = true;
    el('jNote').hidden = true;
    return;
  }

  var bus = new E.Bus(sid, 'c');
  var motion = new E.Motion();
  var sound = new E.Sound();
  var st = E.sanitize({ lang: lang });
  var lastStateSeq = 0;
  var lastBeatAt = 0;
  var pending = null;
  var joined = false;
  var alive = false;

  motion.onExtreme = function (side) {
    var m = E.MODES[st.mode] || E.MODES.eye;
    if (m.sound && joined) sound.beep(side, st.vol, m.visual === 'tap' ? 392 : 523.25);
  };

  // وضعیتی که درمانگر فرستاده. تا وقتی ضربان درمانگر نرسیده، وضعیت قدیمیِ ذخیره‌شده
  // روی سرور اجرا نمی‌شود؛ این‌طوری صفحه‌ای که دیر باز شده ست قدیمی را شروع نمی‌کند.
  function applyState(s, confirmed) {
    if (!s || typeof s.seq !== 'number' || s.seq <= lastStateSeq) return;
    if (!confirmed && Date.now() - lastBeatAt > 8000) {
      if (!pending || s.seq > pending.seq) pending = s;
      return;
    }
    lastStateSeq = s.seq;
    if (pending && pending.seq <= s.seq) pending = null;
    var prevMode = st.mode;
    st = E.sanitize(s);
    if (st.lang !== lang) applyLang(st.lang);
    document.body.style.background = st.bg;
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', st.bg);
    if (st.mode !== prevMode) showModeHint();
    if (!joined) return;
    if (st.run) {
      if (motion.setId !== st.setId) {
        motion.start(st.setId, st.hz, st.cycles);
      } else if (motion.running && !motion.stopping) {
        motion.hz = st.hz;
        motion.target = st.cycles;
      }
    } else if (motion.running) {
      if (st.end === 'auto' && motion.setId === st.setId) {
        var id = st.setId;
        if (st.cycles > 0) motion.target = st.cycles;
        setTimeout(function () { if (motion.running && motion.setId === id) motion.stop(); }, 1500);
      } else {
        motion.stop();
      }
    }
  }

  bus.on('beat', function (b) {
    lastBeatAt = Date.now();
    if (!alive) { alive = true; setStatus('connected'); }
    if (b.st) applyState(b.st, true);
    if (pending) { var p = pending; pending = null; applyState(p, true); }
    bus.publish('client', { type: 'pong', t: b.t });
  });
  bus.on('state', function (s) { applyState(s, false); });
  bus.on('cmd', function (c) { if (c.type === 'testAudio') testAudio(); });

  function ping(type) {
    bus.publish('client', {
      type: type || 'ping',
      joined: joined,
      fs: !!(document.fullscreenElement || document.webkitFullscreenElement),
      au: sound.ready,
      w: window.innerWidth,
      h: window.innerHeight,
      vis: document.visibilityState !== 'hidden'
    });
  }
  bus.onUp = function () { ping('hello'); };
  setInterval(function () { ping(); }, 5000);

  setInterval(function () {
    var ok = Date.now() - lastBeatAt < 9500;
    if (!ok && alive) {
      alive = false;
      if (motion.running) { motion.stop(); setStatus('lost', true); }
      else setStatus('waiting', true);
    } else if (!ok && statusKey !== 'lost') {
      var s = bus.status();
      setStatus(s.up || s.local ? 'waiting' : 'reconnecting', true);
    }
    updateChrome();
  }, 1000);

  // ---------- ورود ----------
  function requestFs() {
    var d = document.documentElement;
    var fn = d.requestFullscreen || d.webkitRequestFullscreen;
    if (!fn) return;
    try {
      var p = fn.call(d);
      if (p && p.catch) p.catch(function () {});
    } catch (e) { /* مرورگر اجازه نداد */ }
  }
  function requestWake() {
    try {
      if (navigator.wakeLock && document.visibilityState === 'visible') {
        navigator.wakeLock.request('screen').catch(function () {});
      }
    } catch (e) { /* پشتیبانی نمی‌شود */ }
  }
  el('joinBtn').addEventListener('click', function () {
    sound.unlock();
    joined = true;
    el('join').hidden = true;
    el('stopBtn').hidden = false;
    requestFs();
    requestWake();
    if (st.run && lastStateSeq && Date.now() - lastBeatAt < 9500) motion.start(st.setId, st.hz, st.cycles);
    showModeHint();
    ping('hello');
    updateChrome();
  });

  // ---------- توقف ----------
  function sendStop() {
    if (!joined) return;
    motion.stop();
    bus.publish('client', { type: 'stop' });
    setStatus('stopSent');
    var b = el('stopBtn');
    b.classList.add('sent');
    setTimeout(function () { b.classList.remove('sent'); }, 2500);
  }
  el('stopBtn').addEventListener('click', sendStop);
  document.addEventListener('keydown', function (e) {
    if (!joined) return;
    if (e.key === 'Escape' || e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) sendStop();
    }
  });

  // ---------- راهنماها ----------
  function showModeHint() {
    var k = st.mode === 'sound' ? 'soundOnly' : st.mode === 'tap' ? 'tap' : '';
    var h = el('hint');
    clearTimeout(hintTimer);
    hintKey = k;
    if (!k || !joined) { h.hidden = true; return; }
    h.textContent = t(k);
    h.hidden = false;
    h.classList.remove('fade');
    hintTimer = setTimeout(function () { h.classList.add('fade'); }, 6000);
  }
  function flashLR(which) {
    el('lrL').classList.toggle('on', which === 'l');
    el('lrR').classList.toggle('on', which === 'r');
  }
  function testAudio() {
    if (!joined) return;
    sound.unlock();
    setTimeout(function () {
      if (!sound.ready) setStatus('audioOff');
      var vol = Math.max(0.5, st.vol);
      flashLR('l');
      sound.beep(-1, vol, 523.25, 0.35);
      setTimeout(function () { flashLR('r'); sound.beep(1, vol, 523.25, 0.35); }, 1000);
      setTimeout(function () { flashLR(''); }, 2100);
    }, 60);
  }
  function updateChrome() {
    var fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    var canFs = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
    el('fsBtn').hidden = !joined || !canFs || !!fsEl;
    el('rotate').hidden = !joined || !(window.innerHeight > window.innerWidth && window.innerWidth < 760);
  }
  el('fsBtn').addEventListener('click', requestFs);
  document.addEventListener('fullscreenchange', function () { updateChrome(); ping(); });
  document.addEventListener('webkitfullscreenchange', function () { updateChrome(); ping(); });
  window.addEventListener('resize', updateChrome);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && joined) requestWake();
    ping();
  });
  document.addEventListener('pointerdown', function () { if (joined) sound.unlock(); });
  window.addEventListener('pagehide', function () { ping('bye'); });

  // ---------- رسم ----------
  var cv = el('stage');
  var ctx = cv.getContext('2d');
  var last = performance.now();
  var wasRunning = false;
  function frame(now) {
    var dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    motion.update(dt);
    var size = E.fitCanvas(cv, ctx);
    E.drawScene(ctx, size.w, size.h, st, motion, {});
    if (motion.running !== wasRunning) {
      wasRunning = motion.running;
      document.body.classList.toggle('running', wasRunning);
    }
    requestAnimationFrame(frame);
  }

  // اگه مراجع لینک جدیدی رو توی همین تب باز کنه، صفحه با جلسه‌ی جدید از نو بارگذاری میشه.
  window.addEventListener('hashchange', function () { location.reload(); });

  setStatus('reconnecting', true);
  bus.connect({ only: hash.only, nolocal: hash.nolocal });
  requestAnimationFrame(frame);

  // برای آزمایش
  window.__emdrClient = { motion: motion, bus: bus, state: function () { return st; } };
})();
