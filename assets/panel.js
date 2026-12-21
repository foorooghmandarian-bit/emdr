/* BLS آنلاین برای EMDR — پنل درمانگر */
(function () {
  'use strict';
  var E = window.EMDR;
  var fa = E.faNum;
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var store = E.makeStore(window.localStorage);
  var sstore = E.makeStore(window.sessionStorage);

  // ---------- جلسه ----------
  var hash = E.readHash();
  var sid = hash.s;
  if (!sid || sid.length < 8) {
    sid = E.randomId(12);
    history.replaceState(null, '', location.pathname + location.search + '#s=' + sid);
  }

  var SETTING_KEYS = ['hz', 'cycles', 'mode', 'dir', 'size', 'color', 'bg', 'vol', 'lang'];
  var DEFAULTS = { hz: 1, cycles: 24, mode: 'eye', dir: 'h', size: 'm', color: E.COLORS[0].hex, bg: E.BGS[0].hex, vol: 0.6, lang: 'fa' };
  var PRESETS = {
    process: { hz: 1.2, cycles: 24 },
    standard: { hz: 1, cycles: 24 },
    resource: { hz: 0.6, cycles: 6 }
  };
  var MODE_LABEL = { eye: 'حرکت چشم', eyesound: 'چشم و صدا', sound: 'فقط صدا', tap: 'تپ پروانه‌ای' };

  var saved = E.sanitize(Object.assign({}, DEFAULTS, store.get('fr-emdr-settings', {})));
  var state = { v: 1, run: false, setId: 0, setNo: 0, end: null };
  SETTING_KEYS.forEach(function (k) { state[k] = saved[k]; });

  var logKey = 'fr-emdr-log-' + sid;
  var checkKey = 'fr-emdr-check-' + sid;
  var log = sstore.get(logKey, []);
  if (!Array.isArray(log)) log = [];
  state.setNo = log.reduce(function (m, r) { return Math.max(m, r.no || 0); }, 0);

  var bus = new E.Bus(sid, 't');
  var motion = new E.Motion();
  var sound = new E.Sound();
  var loadedAt = Date.now();
  var current = null;
  state.seq = bus.nextSeq();

  function fmtHz(v) { return String(Math.round(v * 100) / 100); }

  // ---------- انتشار وضعیت ----------
  function snapshot() { return Object.assign({}, state); }
  function publishState() { bus.publish('state', snapshot(), { retain: true }); }
  function beat() { bus.publish('beat', { t: Date.now(), st: snapshot() }); }

  var commitTimer = null;
  var lastCommit = 0;
  function commit() {
    if (commitTimer) { clearTimeout(commitTimer); commitTimer = null; }
    state.seq = bus.nextSeq();
    publishState();
    lastCommit = Date.now();
    var s = {};
    SETTING_KEYS.forEach(function (k) { s[k] = state[k]; });
    store.set('fr-emdr-settings', s);
    renderControls();
  }
  function commitSoon() {
    renderControls();
    if (commitTimer) return;
    commitTimer = setTimeout(function () { commitTimer = null; commit(); }, Math.max(0, 150 - (Date.now() - lastCommit)));
  }

  bus.onUp = function () { publishState(); beat(); };
  bus.onStatus = renderNet;
  setInterval(beat, E.CONFIG.beatMs);

  // اگه این جلسه قبلاً باز بوده (مثلاً صفحه رفرش شده)، تنظیمات قبلی رو بردار.
  var adopted = false;
  bus.on('state', function (msg) {
    if (adopted || Date.now() - loadedAt > 3000) return;
    adopted = true;
    var s = E.sanitize(msg);
    SETTING_KEYS.forEach(function (k) { state[k] = s[k]; });
    state.setId = Math.max(state.setId, s.setId);
    state.setNo = Math.max(state.setNo, s.setNo);
    if (s.run) { state.run = false; state.end = 'reload'; }
    commit();
    renderRun();
  });

  // ---------- مراجع ----------
  var clients = {};
  bus.on('client', function (m) {
    var c = clients[m.from] || (clients[m.from] = { first: Date.now() });
    c.last = Date.now();
    if (m.type === 'hello' || m.type === 'ping') {
      c.joined = !!m.joined;
      c.fs = !!m.fs;
      c.au = !!m.au;
      c.vis = m.vis !== false;
      c.w = Math.max(0, Math.round(+m.w || 0));
      c.h = Math.max(0, Math.round(+m.h || 0));
      if (m.type === 'hello') { publishState(); beat(); }
    } else if (m.type === 'pong') {
      var r = Date.now() - m.t;
      if (typeof m.t === 'number' && r >= 0 && r < 30000) c.rtt = r;
    } else if (m.type === 'stop') {
      onClientStop();
    } else if (m.type === 'bye') {
      c.last = 0;
    }
    renderClient();
  });

  function onClientStop() {
    if (state.run) stopSet('client');
    $('#stopAlertTime').textContent = fa(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
    $('#stopAlert').hidden = false;
    sound.chime();
  }
  $('#dismissAlert').addEventListener('click', function () { $('#stopAlert').hidden = true; });

  // ---------- اجرای ست ----------
  function startSet() {
    state.setId += 1;
    state.setNo += 1;
    state.run = true;
    state.end = null;
    current = { no: state.setNo, start: Date.now(), hz: state.hz, target: state.cycles, mode: state.mode, dir: state.dir, sud: '', note: '' };
    motion.start(state.setId, state.hz, state.cycles);
    $('#stopAlert').hidden = true;
    commit();
    beat();
    renderRun();
  }
  function stopSet(reason) {
    if (!state.run) return;
    state.run = false;
    state.end = reason || 'manual';
    if (reason !== 'auto') motion.stop();
    if (current) {
      current.dur = Math.max(0, Math.round((Date.now() - current.start) / 1000));
      var done = motion.cycles;
      if (current.target > 0) done = Math.min(done, current.target);
      current.done = done;
      current.end = state.end;
      log.push(current);
      current = null;
      saveLog();
      renderLog();
    }
    commit();
    beat();
    renderRun();
  }
  motion.onAutoEnd = function () { stopSet('auto'); };
  function toggle() {
    sound.unlock();
    if (state.run) stopSet('manual'); else startSet();
  }
  $('#goBtn').addEventListener('click', toggle);

  function setHz(v) {
    v = Math.round(E.clamp(v, 0.4, 1.6) * 20) / 20;
    state.hz = v;
    if (motion.running) motion.hz = v;
    if (current) current.hz = v;
    commitSoon();
  }
  function setCycles(n) {
    state.cycles = n;
    if (motion.running) motion.target = n;
    if (current) current.target = n;
  }

  // ---------- کنترل‌ها ----------
  function fillSwatches(sel, list) {
    var box = $(sel);
    list.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-v', c.hex);
      b.setAttribute('aria-label', c.name);
      b.title = c.name;
      b.style.background = c.hex;
      box.appendChild(b);
    });
  }
  fillSwatches('#colorSeg', E.COLORS);
  fillSwatches('#bgSeg', E.BGS);

  function bindSeg(sel, fn) {
    $(sel).addEventListener('click', function (e) {
      var b = e.target.closest('button[data-v]');
      if (b) fn(b.getAttribute('data-v'));
    });
  }
  bindSeg('#presetSeg', function (v) {
    var p = PRESETS[v];
    state.hz = p.hz;
    if (motion.running) motion.hz = p.hz;
    if (current) current.hz = p.hz;
    setCycles(p.cycles);
    commit();
  });
  bindSeg('#cycleSeg', function (v) { setCycles(parseInt(v, 10) || 0); commit(); });
  bindSeg('#modeSeg', function (v) { state.mode = v; if (current) current.mode = v; commit(); });
  bindSeg('#dirSeg', function (v) { state.dir = v; if (current) current.dir = v; commit(); });
  bindSeg('#sizeSeg', function (v) { state.size = v; commit(); });
  bindSeg('#colorSeg', function (v) { state.color = v; commit(); });
  bindSeg('#bgSeg', function (v) { state.bg = v; commit(); });
  bindSeg('#langSeg', function (v) { state.lang = v; commit(); renderLink(); });
  $('#speed').addEventListener('input', function (e) { setHz(parseFloat(e.target.value)); });
  $('#vol').addEventListener('input', function (e) { state.vol = parseFloat(e.target.value); commitSoon(); });

  $('#testAudio').addEventListener('click', function () {
    var b = this;
    bus.publish('cmd', { type: 'testAudio' });
    b.textContent = 'فرستاده شد';
    setTimeout(function () { b.textContent = 'تست هدفون: چپ، بعد راست'; }, 1800);
  });

  function pressed(sel, val) {
    $$(sel + ' button[data-v]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === String(val)));
    });
  }
  function renderControls() {
    var sp = $('#speed');
    if (document.activeElement !== sp) sp.value = state.hz;
    $('#speedOut').textContent = fa(fmtHz(state.hz)) + ' رفت‌وبرگشت در ثانیه';
    var pk = Object.keys(PRESETS).filter(function (k) {
      return Math.abs(PRESETS[k].hz - state.hz) < 0.001 && PRESETS[k].cycles === state.cycles;
    })[0] || '';
    pressed('#presetSeg', pk);
    pressed('#cycleSeg', state.cycles);
    pressed('#modeSeg', state.mode);
    pressed('#dirSeg', state.dir);
    pressed('#sizeSeg', state.size);
    pressed('#colorSeg', state.color);
    pressed('#bgSeg', state.bg);
    pressed('#langSeg', state.lang);
    var vol = $('#vol');
    if (document.activeElement !== vol) vol.value = state.vol;
    $('#volOut').textContent = fa(Math.round(state.vol * 100)) + '٪';
    $('#volRow').classList.toggle('dim', !E.MODES[state.mode].sound);
    var tgt = current ? current.target : state.cycles;
    $('#cycleOf').textContent = tgt ? ' از ' + fa(tgt) : '';
    var dot = E.MODES[state.mode].visual === 'dot';
    $$('#dirSeg button, #sizeSeg button').forEach(function (b) { b.disabled = !dot; });
  }
  function renderRun() {
    var go = $('#goBtn');
    go.textContent = state.run ? 'توقف ست' : 'شروع ست';
    go.classList.toggle('stop', state.run);
    go.setAttribute('aria-pressed', String(state.run));
    $('#setNo').textContent = fa(state.setNo);
    renderControls();
  }

  // ---------- وضعیت اتصال ----------
  function renderNet(st) {
    st = st || bus.status();
    var p = $('#netPill');
    if (st.up) {
      p.textContent = 'اتصال: ' + fa(st.up) + ' از ' + fa(st.total) + ' مسیر';
      p.className = 'pill ' + (st.up >= 2 ? 'ok' : 'warn');
    } else {
      p.textContent = 'در حال اتصال…';
      p.className = 'pill bad';
    }
    p.title = st.list.map(function (t) { return t.name + ': ' + (t.ok ? 'وصل' : 'قطع'); }).join('\n');
  }

  function activeClient() {
    var best = null;
    Object.keys(clients).forEach(function (k) {
      var c = clients[k];
      if (!best || c.last > best.last) best = c;
    });
    return best;
  }
  function setDD(sel, text, warn) {
    var d = $(sel);
    d.textContent = text;
    d.classList.toggle('warn', !!warn);
  }
  function renderClient() {
    var c = activeClient();
    var p = $('#clientPill');
    var info = $('#clientInfo');
    var online = c && Date.now() - c.last < 13000;
    if (!online) {
      p.textContent = c ? 'ارتباط با مراجع قطع شده' : 'مراجع هنوز وصل نشده';
      p.className = 'pill ' + (c ? 'bad' : 'idle');
      info.hidden = true;
      return;
    }
    p.textContent = c.joined ? 'مراجع وارد جلسه شده' : 'مراجع صفحه رو باز کرده، هنوز وارد نشده';
    p.className = 'pill ' + (c.joined ? 'ok' : 'warn');
    info.hidden = false;
    setDD('#ciFs', c.fs ? 'بله' : 'نه', !c.fs);
    setDD('#ciAu', c.au ? 'فعال' : 'غیرفعال', E.MODES[state.mode].sound && !c.au);
    setDD('#ciRtt', c.rtt != null ? fa(c.rtt) + ' میلی‌ثانیه' : '—', c.rtt > 600);
    var scr = $('#ciScr');
    scr.innerHTML = '';
    if (c.w && c.h) {
      var span = document.createElement('span');
      span.dir = 'ltr';
      span.textContent = fa(c.w) + '×' + fa(c.h);
      scr.appendChild(span);
      if (c.h > c.w) scr.appendChild(document.createTextNode(' (عمودی)'));
      scr.classList.toggle('warn', c.h > c.w && c.w < 760);
      $('#rail').style.aspectRatio = String(E.clamp(c.w / c.h, 0.6, 2.4));
    } else {
      scr.textContent = '—';
    }
    setDD('#ciVis', c.vis ? 'بله' : 'نه، رفته سراغ برنامه‌ی دیگه', !c.vis);
  }
  setInterval(renderClient, 2000);

  // ---------- لینک ----------
  function clientLink() {
    var base = location.href.split('#')[0].split('?')[0].replace(/index\.html?$/, '');
    if (base.slice(-1) !== '/') base = base.replace(/[^\/]*$/, '');
    return base + 'c.html#s=' + sid + (state.lang !== 'fa' ? '&l=' + state.lang : '');
  }
  function renderLink() {
    var l = clientLink();
    $('#clientLink').value = l;
    $('#openClient').href = l;
  }
  function copyText(text, btn, label) {
    var done = function () {
      btn.textContent = 'کپی شد';
      setTimeout(function () { btn.textContent = label; }, 1600);
    };
    var fallback = function () {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { /* کاربر خودش کپی کنه */ }
      document.body.removeChild(ta);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }
  $('#copyBtn').addEventListener('click', function () { copyText(clientLink(), this, 'کپی'); });
  $('#clientLink').addEventListener('focus', function () { this.select(); });
  if (navigator.share) {
    $('#shareBtn').hidden = false;
    $('#shareBtn').addEventListener('click', function () {
      navigator.share({ title: 'جلسه‌ی EMDR', url: clientLink() }).catch(function () {});
    });
  }
  $('#newSession').addEventListener('click', function () {
    if (state.run && !confirm('یه ست در حال اجراست. متوقفش کنم و جلسه‌ی جدید بسازم؟')) return;
    if (state.run) stopSet('manual');
    location.hash = '#s=' + E.randomId(12);
    location.reload();
  });

  // ---------- گزارش ----------
  var saveTimer = null;
  function saveLog() { sstore.set(logKey, log); }
  function saveLogSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveLog, 300);
  }
  function renderLog() {
    var tb = $('#logBody');
    tb.innerHTML = '';
    $('#logEmpty').hidden = log.length > 0;
    $('#logTable').hidden = log.length === 0;
    log.slice().reverse().forEach(function (r) {
      var tr = document.createElement('tr');
      var cells = [
        fa(r.no),
        fa(E.mmss(r.dur)),
        fa(r.done) + (r.target ? ' از ' + fa(r.target) : ''),
        MODE_LABEL[r.mode] || '',
        fa(fmtHz(r.hz))
      ];
      cells.forEach(function (txt, i) {
        var td = document.createElement('td');
        td.textContent = txt;
        if (i === 3 && r.end === 'client') {
          var tag = document.createElement('span');
          tag.className = 'tag';
          tag.textContent = 'توقف مراجع';
          td.appendChild(tag);
        }
        tr.appendChild(td);
      });
      var tdS = document.createElement('td');
      var sel = document.createElement('select');
      sel.setAttribute('aria-label', 'SUD ست ' + r.no);
      ['', 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].forEach(function (v) {
        var o = document.createElement('option');
        o.value = String(v);
        o.textContent = v === '' ? '–' : fa(v);
        sel.appendChild(o);
      });
      sel.value = r.sud == null ? '' : String(r.sud);
      sel.addEventListener('change', function () { r.sud = sel.value; saveLog(); });
      tdS.appendChild(sel);
      tr.appendChild(tdS);
      var tdN = document.createElement('td');
      var inp = document.createElement('input');
      inp.type = 'text';
      inp.value = r.note || '';
      inp.placeholder = 'یادداشت';
      inp.setAttribute('aria-label', 'یادداشت ست ' + r.no);
      inp.addEventListener('input', function () { r.note = inp.value; saveLogSoon(); });
      tdN.appendChild(inp);
      tr.appendChild(tdN);
      tb.appendChild(tr);
    });
  }
  $('#copyLog').addEventListener('click', function () {
    if (!log.length) return;
    var lines = ['گزارش ست‌های BLS، ' + new Date().toLocaleDateString('fa-IR')];
    log.forEach(function (r) {
      var parts = [
        fa(r.done) + (r.target ? ' از ' + fa(r.target) : '') + ' رفت‌وبرگشت در ' + fa(E.mmss(r.dur)),
        MODE_LABEL[r.mode] || '',
        'سرعت ' + fa(fmtHz(r.hz))
      ];
      if (r.sud !== '' && r.sud != null) parts.push('SUD ' + fa(r.sud));
      if (r.end === 'client') parts.push('با علامت توقف مراجع');
      if (r.note) parts.push('یادداشت: ' + r.note);
      lines.push('ست ' + fa(r.no) + ': ' + parts.join('، '));
    });
    copyText(lines.join('\n'), this, 'کپی گزارش');
  });
  $('#clearLog').addEventListener('click', function () {
    if (!log.length || !confirm('گزارش این جلسه پاک بشه؟')) return;
    log = [];
    saveLog();
    renderLog();
  });

  // ---------- چک‌لیست ----------
  var checks = sstore.get(checkKey, {});
  function renderCounts() {
    [['#preList', '#preCount'], ['#postList', '#postCount']].forEach(function (p) {
      var all = $$(p[0] + ' input');
      var n = all.filter(function (c) { return c.checked; }).length;
      $(p[1]).textContent = fa(n) + ' از ' + fa(all.length);
    });
  }
  $$('#checkSec input[type=checkbox]').forEach(function (cb) {
    cb.checked = !!checks[cb.name];
    cb.addEventListener('change', function () {
      checks[cb.name] = cb.checked;
      sstore.set(checkKey, checks);
      renderCounts();
    });
  });

  // ---------- صفحه‌کلید ----------
  function typing(el) {
    var tag = (el && el.tagName || '').toLowerCase();
    return tag === 'textarea' || tag === 'select' || (tag === 'input' && el.type !== 'range' && el.type !== 'checkbox');
  }
  document.addEventListener('keydown', function (e) {
    if (typing(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) toggle();
    } else if (e.key === 'Escape') {
      stopSet('manual');
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.target.type !== 'range') {
      e.preventDefault();
      setHz(state.hz + (e.key === 'ArrowUp' ? 0.05 : -0.05));
    }
  });
  document.addEventListener('keyup', function (e) {
    if (!typing(e.target) && (e.code === 'Space' || e.key === ' ')) e.preventDefault();
  });
  document.addEventListener('pointerdown', function () { sound.unlock(); });
  window.addEventListener('pagehide', function () {
    if (state.run) {
      state.run = false;
      state.end = 'manual';
      state.seq = bus.nextSeq();
      publishState();
    }
  });

  // ---------- پیش‌نمایش ----------
  var cv = $('#preview');
  var ctx = cv.getContext('2d');
  var last = performance.now();
  var shown = '';
  function updateCounters() {
    var cyc = 0, secs = 0;
    if (current) {
      cyc = motion.cycles;
      if (current.target > 0) cyc = Math.min(cyc, current.target);
      secs = (Date.now() - current.start) / 1000;
    } else if (log.length) {
      cyc = log[log.length - 1].done;
      secs = log[log.length - 1].dur;
    }
    var key = cyc + '|' + Math.floor(secs);
    if (key !== shown) {
      shown = key;
      $('#cycleNow').textContent = fa(cyc);
      $('#timer').textContent = fa(E.mmss(Math.floor(secs)));
    }
    var t = current ? current.target : 0;
    $('#progBar').style.width = (t > 0 ? Math.min(100, motion.phase / t * 100) : 0) + '%';
  }
  function frame(now) {
    var dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    motion.update(dt);
    var size = E.fitCanvas(cv, ctx);
    E.drawScene(ctx, size.w, size.h, state, motion, { minDot: 8 });
    updateCounters();
    requestAnimationFrame(frame);
  }

  // اگه لینک توی همین تب عوض بشه، صفحه با جلسه‌ی جدید از نو بارگذاری میشه.
  window.addEventListener('hashchange', function () { location.reload(); });

  // ---------- شروع ----------
  renderLink();
  renderLog();
  renderCounts();
  renderRun();
  renderNet();
  renderClient();
  bus.connect({ only: hash.only, nolocal: hash.nolocal });
  requestAnimationFrame(frame);

  // برای آزمایش
  window.__emdrPanel = { state: state, motion: motion, bus: bus, clients: clients, log: function () { return log; } };
})();
