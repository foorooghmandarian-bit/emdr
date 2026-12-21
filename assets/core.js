/*!
 * BLS آنلاین برای EMDR — هسته‌ی مشترک
 * همگام‌سازی زنده، موتور حرکت، صدای دوطرفه و رسم صحنه.
 *
 * همگام‌سازی از چند مسیر هم‌زمان انجام می‌شود و پیام‌های تکراری حذف می‌شوند:
 *   ۱. Supabase Realtime (کانال broadcast، بدون ذخیره در دیتابیس)
 *   ۲. سه بروکر عمومی MQTT روی WebSocket امن
 *   ۳. BroadcastChannel (وقتی هر دو صفحه در یک مرورگر باز باشند)
 * هیچ داده‌ای از مراجع ذخیره نمی‌شود؛ فقط فرمان‌ها و تنظیمات BLS رد و بدل می‌شوند.
 */
(function (g) {
  'use strict';

  var CONFIG = {
    supabaseUrl: 'https://chocsglmwlflwtumrcdd.supabase.co',
    // کلید عمومی (publishable) که برای استفاده در مرورگر ساخته شده است.
    supabaseKey: 'sb_publishable_aFM7fZ61t4Leg69OePSYeQ_twpspeRQ',
    // دو بروکر اول روی پورت ۴۴۳ هستند که در شبکه‌های محدود هم معمولاً باز است.
    brokers: [
      { name: 'eclipse', url: 'wss://mqtt.eclipseprojects.io:443/mqtt' },
      { name: 'shiftr', url: 'wss://public.cloud.shiftr.io:443', username: 'public', password: 'public' },
      { name: 'emqx', url: 'wss://broker.emqx.io:8084/mqtt' },
      { name: 'hivemq', url: 'wss://broker.hivemq.com:8884/mqtt' },
      { name: 'mosquitto', url: 'wss://test.mosquitto.org:8081' }
    ],
    topicRoot: 'fr-emdr/v1/',
    beatMs: 3000
  };

  var COLORS = [
    { hex: '#F4EBD0', name: 'مهتابی' },
    { hex: '#8FD5B0', name: 'سبز' },
    { hex: '#8CC8F5', name: 'آبی' },
    { hex: '#F5C46A', name: 'کهربایی' }
  ];
  var BGS = [
    { hex: '#0F1B26', name: 'شب' },
    { hex: '#000000', name: 'سیاه' },
    { hex: '#2B3138', name: 'خاکستری' }
  ];
  // visual: چیزی که مراجع می‌بیند؛ sound: صدای دوطرفه در هدفون
  var MODES = {
    eye: { visual: 'dot', sound: false },
    eyesound: { visual: 'dot', sound: true },
    sound: { visual: 'none', sound: true },
    tap: { visual: 'tap', sound: true }
  };

  // ---------- ابزارها ----------
  var ALPH = 'abcdefghjkmnpqrstuvwxyz23456789';
  function randomId(n) {
    var b = new Uint8Array(n);
    g.crypto.getRandomValues(b);
    var s = '';
    for (var i = 0; i < n; i++) s += ALPH[b[i] % ALPH.length];
    return s;
  }

  function readHash() {
    var p = new URLSearchParams((g.location.hash || '').replace(/^#/, ''));
    return {
      s: (p.get('s') || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 32),
      l: p.get('l') || '',
      only: (p.get('only') || '').split(',').filter(Boolean),
      nolocal: p.get('nolocal') === '1'
    };
  }

  var FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
  function faNum(v) {
    return String(v).replace(/[0-9]/g, function (d) { return FA_DIGITS[+d]; }).replace(/\./g, '٫');
  }
  function mmss(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function makeStore(area) {
    return {
      get: function (k, d) {
        try { var v = area.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; }
      },
      set: function (k, v) {
        try { area.setItem(k, JSON.stringify(v)); } catch (e) { /* حالت خصوصی مرورگر */ }
      }
    };
  }

  // همه‌ی مقادیری که از شبکه می‌رسند قبل از استفاده پاک‌سازی می‌شوند.
  function hex(v, d) { return /^#[0-9a-fA-F]{6}$/.test(v || '') ? String(v).toUpperCase() : d; }
  function sanitize(s) {
    s = s || {};
    var vol = parseFloat(s.vol);
    return {
      seq: typeof s.seq === 'number' ? s.seq : 0,
      run: !!s.run,
      setId: Number.isFinite(+s.setId) ? Math.max(0, Math.floor(+s.setId)) : 0,
      setNo: Number.isFinite(+s.setNo) ? Math.max(0, Math.floor(+s.setNo)) : 0,
      end: typeof s.end === 'string' ? s.end.slice(0, 12) : null,
      hz: clamp(parseFloat(s.hz) || 1, 0.3, 2),
      cycles: clamp(Math.round(parseFloat(s.cycles) || 0), 0, 200),
      mode: MODES[s.mode] ? s.mode : 'eye',
      dir: ['h', 'v', 'd1', 'd2'].indexOf(s.dir) >= 0 ? s.dir : 'h',
      size: ['s', 'm', 'l'].indexOf(s.size) >= 0 ? s.size : 'm',
      color: hex(s.color, COLORS[0].hex),
      bg: hex(s.bg, BGS[0].hex),
      vol: Number.isFinite(vol) ? clamp(vol, 0, 1) : 0.6,
      lang: ['fa', 'en', 'de'].indexOf(s.lang) >= 0 ? s.lang : 'fa'
    };
  }

  // ---------- مسیرهای همگام‌سازی ----------
  function LocalTransport(bus) {
    var self = this;
    this.name = 'local';
    this.ok = false;
    try {
      this.bc = new BroadcastChannel('fr-emdr-' + bus.sid);
      this.bc.onmessage = function (e) {
        var d = e.data;
        if (d && d.kind) bus._deliver(d.kind, d.msg, self.name);
      };
      this.ok = true;
    } catch (e) { /* مرورگر قدیمی */ }
  }
  LocalTransport.prototype.publish = function (kind, msg) {
    if (this.bc) this.bc.postMessage({ kind: kind, msg: msg });
  };

  function SupaTransport(bus) {
    var self = this;
    this.name = 'supabase';
    this.ok = false;
    try {
      var client = g.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        realtime: { params: { eventsPerSecond: 20 } }
      });
      var ch = client.channel('fr-emdr-' + bus.sid, { config: { broadcast: { self: false, ack: false } } });
      ['state', 'beat', 'client', 'cmd'].forEach(function (kind) {
        ch.on('broadcast', { event: kind }, function (p) { bus._deliver(kind, p && p.payload, self.name); });
      });
      ch.subscribe(function (status) {
        var was = self.ok;
        self.ok = status === 'SUBSCRIBED';
        if (self.ok && !was) bus._up(self); else if (was !== self.ok) bus._status();
      });
      this.ch = ch;
    } catch (e) { if (g.console) console.warn('supabase', e); }
  }
  SupaTransport.prototype.publish = function (kind, msg) {
    if (!this.ok || !this.ch) return;
    var p = this.ch.send({ type: 'broadcast', event: kind, payload: msg });
    if (p && p.catch) p.catch(function () {});
  };

  function MqttTransport(bus, broker) {
    var self = this;
    this.name = broker.name;
    this.ok = false;
    this.base = CONFIG.topicRoot + bus.sid + '/';
    try {
      var opts = {
        clientId: 'fremdr_' + randomId(10),
        clean: true,
        keepalive: 30,
        reconnectPeriod: 5000,
        connectTimeout: 10000,
        protocolVersion: 4
      };
      if (broker.username) { opts.username = broker.username; opts.password = broker.password; }
      var c = g.mqtt.connect(broker.url, opts);
      c.on('connect', function () {
        self.ok = true;
        c.subscribe(self.base + '+', { qos: 0 });
        bus._up(self);
      });
      var down = function () { if (self.ok) { self.ok = false; bus._status(); } };
      c.on('close', down);
      c.on('offline', down);
      c.on('error', function () {});
      c.on('message', function (topic, payload) {
        if (topic.indexOf(self.base) !== 0) return;
        var msg;
        try { msg = JSON.parse(payload.toString()); } catch (e) { return; }
        bus._deliver(topic.slice(self.base.length), msg, self.name);
      });
      this.c = c;
    } catch (e) { if (g.console) console.warn('mqtt', broker.name, e); }
  }
  MqttTransport.prototype.publish = function (kind, msg, opts) {
    if (!this.ok || !this.c) return;
    this.c.publish(this.base + kind, JSON.stringify(msg), { qos: 0, retain: !!(opts && opts.retain) });
  };

  // ---------- گذرگاه پیام ----------
  function Bus(sid, role) {
    this.sid = sid;
    this.role = role;
    this.id = role + ':' + randomId(8);
    this.handlers = {};
    this.last = {};
    this._seq = 0;
    this.transports = [];
    this.onStatus = null;
    this.onUp = null;
  }
  Bus.prototype.connect = function (opts) {
    opts = opts || {};
    var only = opts.only || [];
    var want = function (name) { return !only.length || only.indexOf(name) >= 0; };
    if (!opts.nolocal && want('local')) this.transports.push(new LocalTransport(this));
    if (g.supabase && g.supabase.createClient && want('supabase')) this.transports.push(new SupaTransport(this));
    if (g.mqtt && g.mqtt.connect) {
      for (var i = 0; i < CONFIG.brokers.length; i++) {
        if (want(CONFIG.brokers[i].name)) this.transports.push(new MqttTransport(this, CONFIG.brokers[i]));
      }
    }
    this._status();
  };
  Bus.prototype.nextSeq = function () {
    this._seq = Math.max(this._seq + 1, Date.now());
    return this._seq;
  };
  Bus.prototype.on = function (kind, fn) {
    (this.handlers[kind] = this.handlers[kind] || []).push(fn);
  };
  Bus.prototype.publish = function (kind, msg, opts) {
    msg.from = this.id;
    if (typeof msg.seq !== 'number') msg.seq = this.nextSeq();
    for (var i = 0; i < this.transports.length; i++) {
      try { this.transports[i].publish(kind, msg, opts); } catch (e) { /* مسیر بعدی */ }
    }
  };
  Bus.prototype._deliver = function (kind, msg, via) {
    if (!msg || typeof msg !== 'object' || typeof msg.seq !== 'number') return;
    if (typeof msg.from !== 'string' || msg.from === this.id) return;
    var key = kind + '|' + msg.from;
    if (msg.seq <= (this.last[key] || 0)) return; // تکراری از مسیر دیگر
    this.last[key] = msg.seq;
    var hs = this.handlers[kind] || [];
    for (var i = 0; i < hs.length; i++) {
      try { hs[i](msg, via); } catch (e) { if (g.console) console.error(e); }
    }
  };
  Bus.prototype._up = function (t) {
    if (this.onUp) this.onUp(t);
    this._status();
  };
  Bus.prototype._status = function () {
    if (this.onStatus) this.onStatus(this.status());
  };
  Bus.prototype.status = function () {
    var net = this.transports.filter(function (t) { return t.name !== 'local'; });
    var local = this.transports.filter(function (t) { return t.name === 'local'; })[0];
    return {
      up: net.filter(function (t) { return t.ok; }).length,
      total: net.length,
      local: !!(local && local.ok),
      list: net.map(function (t) { return { name: t.name, ok: t.ok }; })
    };
  };

  // ---------- موتور حرکت ----------
  // مکان = پوش × sin(2π × فاز)؛ هر واحد فاز یک رفت‌وبرگشت کامل است.
  // شروع و پایان با پوش نرم انجام می‌شود تا نقطه از مرکز باز شود و به مرکز برگردد.
  function Motion() {
    this.phase = 0;
    this.hz = 1;
    this.target = 24;
    this.setId = null;
    this.running = false;
    this.stopping = false;
    this.auto = false;
    this.env = 0;
    this.flashL = 0;
    this.flashR = 0;
    this.onExtreme = null;
    this.onAutoEnd = null;
    this.onEnd = null;
  }
  Motion.prototype.start = function (setId, hz, target) {
    this.setId = setId;
    this.hz = hz;
    this.target = target || 0;
    this.phase = 0;
    this.env = 0;
    this.running = true;
    this.stopping = false;
    this.auto = false;
  };
  Motion.prototype.stop = function () {
    if (this.running && !this.stopping) this.stopping = true;
  };
  Object.defineProperty(Motion.prototype, 'cycles', { get: function () { return Math.floor(this.phase); } });
  Motion.prototype.update = function (dt) {
    this.flashL = Math.max(0, this.flashL - dt / 0.45);
    this.flashR = Math.max(0, this.flashR - dt / 0.45);
    if (!this.running) return;
    var prev = this.phase;
    this.phase += this.hz * dt;
    if (this.stopping) {
      this.env -= dt / 0.4;
      if (this.env <= 0) {
        this.env = 0;
        this.running = false;
        this.stopping = false;
        if (this.onEnd) this.onEnd();
      }
      return;
    }
    this.env = Math.min(1, this.env + dt / 0.4);
    // دو سر مسیر: راست در فاز k+0.25، چپ در فاز k+0.75
    var nPrev = Math.floor((prev - 0.25) * 2), nNow = Math.floor((this.phase - 0.25) * 2);
    for (var n = nPrev + 1; n <= nNow; n++) {
      if (n < 0) continue;
      var side = n % 2 === 0 ? 1 : -1;
      if (side > 0) this.flashR = 1; else this.flashL = 1;
      if (this.onExtreme) this.onExtreme(side);
    }
    if (this.target > 0 && this.phase >= this.target) {
      this.stopping = true;
      this.auto = true;
      if (this.onAutoEnd) this.onAutoEnd();
    }
  };
  Motion.prototype.pos = function () {
    return this.env * Math.sin(2 * Math.PI * this.phase);
  };

  // ---------- صدا ----------
  function Sound() { this.ctx = null; }
  Sound.prototype.unlock = function () {
    try {
      if (!this.ctx) {
        var AC = g.AudioContext || g.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended' && this.ctx.resume) this.ctx.resume();
      var b = this.ctx.createBuffer(1, 1, 22050), s = this.ctx.createBufferSource();
      s.buffer = b;
      s.connect(this.ctx.destination);
      s.start(0);
      return true;
    } catch (e) { return false; }
  };
  Object.defineProperty(Sound.prototype, 'ready', {
    get: function () { return !!this.ctx && this.ctx.state === 'running'; }
  });
  // side: ۱- چپ، ۰ وسط، ۱ راست
  Sound.prototype.beep = function (side, vol, freq, len) {
    if (!this.ready) return;
    var ctx = this.ctx, t = ctx.currentTime + 0.004, L = len || 0.16;
    var o = ctx.createOscillator(), gn = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq || 523.25;
    var peak = Math.max(0.0002, 0.55 * (vol == null ? 0.6 : vol));
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.exponentialRampToValueAtTime(peak, t + 0.008);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + L);
    o.connect(gn);
    if (side && ctx.createStereoPanner) {
      var p = ctx.createStereoPanner();
      p.pan.value = side;
      gn.connect(p);
      p.connect(ctx.destination);
    } else if (side) {
      var m = ctx.createChannelMerger(2);
      gn.connect(m, 0, side < 0 ? 0 : 1);
      m.connect(ctx.destination);
    } else {
      gn.connect(ctx.destination);
    }
    o.start(t);
    o.stop(t + L + 0.02);
  };
  Sound.prototype.chime = function () {
    var self = this;
    this.unlock();
    this.beep(0, 0.7, 659.25, 0.35);
    setTimeout(function () { self.beep(0, 0.7, 880, 0.5); }, 180);
  };

  // ---------- رسم ----------
  function fitCanvas(cv, ctx) {
    var dpr = Math.min(g.devicePixelRatio || 1, 3);
    var w = cv.clientWidth, h = cv.clientHeight;
    var W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w: w, h: h };
  }
  function circle(ctx, x, y, r, col) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2);
    ctx.fill();
  }
  function pad(ctx, x, y, r, col, f) {
    ctx.globalAlpha = 0.28 + 0.72 * f;
    ctx.lineWidth = Math.max(2, r * 0.06);
    ctx.strokeStyle = col;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    if (f > 0) {
      ctx.globalAlpha = 0.85 * f;
      circle(ctx, x, y, r * 0.9, col);
    }
    ctx.globalAlpha = 1;
  }
  var SIZE = { s: 0.04, m: 0.06, l: 0.085 };
  function drawScene(ctx, w, h, st, m, opts) {
    opts = opts || {};
    var col = st.color || COLORS[0].hex;
    ctx.globalAlpha = 1;
    ctx.fillStyle = st.bg || BGS[0].hex;
    ctx.fillRect(0, 0, w, h);
    var visual = (MODES[st.mode] || MODES.eye).visual;
    var minWH = Math.min(w, h);

    if (visual === 'tap') {
      var pr = Math.max(14, minWH * 0.14);
      pad(ctx, w * 0.27, h / 2, pr, col, m.flashL);
      pad(ctx, w * 0.73, h / 2, pr, col, m.flashR);
      return;
    }

    var d = clamp(minWH * (SIZE[st.size] || SIZE.m), opts.minDot || 14, 110);
    var r = d / 2;
    if (visual === 'none') {
      ctx.globalAlpha = 0.2;
      circle(ctx, w / 2, h / 2, Math.max(2.5, r * 0.25), col);
      ctx.globalAlpha = 1;
      return;
    }
    var ax = Math.max(0, w / 2 - Math.max(r + 10, w * 0.04));
    var ay = Math.max(0, h / 2 - Math.max(r + 10, h * 0.06));
    var p = m.pos(), x = w / 2, y = h / 2;
    if (st.dir === 'v') { y = h / 2 - p * ay; }
    else if (st.dir === 'd1') { x = w / 2 + p * ax; y = h / 2 - p * ay; }
    else if (st.dir === 'd2') { x = w / 2 + p * ax; y = h / 2 + p * ay; }
    else { x = w / 2 + p * ax; }
    var resting = !m.running;
    ctx.globalAlpha = resting ? 0.18 : 0.13;
    circle(ctx, x, y, r * 1.9, col);
    ctx.globalAlpha = resting ? 0.45 : 1;
    circle(ctx, x, y, r, col);
    ctx.globalAlpha = 1;
  }

  g.EMDR = {
    CONFIG: CONFIG,
    COLORS: COLORS,
    BGS: BGS,
    MODES: MODES,
    randomId: randomId,
    readHash: readHash,
    faNum: faNum,
    mmss: mmss,
    clamp: clamp,
    makeStore: makeStore,
    sanitize: sanitize,
    Bus: Bus,
    Motion: Motion,
    Sound: Sound,
    fitCanvas: fitCanvas,
    drawScene: drawScene
  };
})(window);
