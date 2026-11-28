/* Night Shift — the world: event scheduler, radio, UART, PIRs, people, battery, modem, server.
   Simulated time is in microseconds. Boards run until they wait; events run in time order. */
(function (G) {
'use strict';
const SP = G.SP;
const A = () => SP.ASSUME;

class Heap {
  constructor() { this.a = []; this.seq = 0; }
  push(t, fn) { const a = this.a; a.push({ t, fn, s: this.seq++ }); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (less(a[i], a[p])) { [a[i], a[p]] = [a[p], a[i]]; i = p; } else break; } }
  peek() { return this.a.length ? this.a[0].t : Infinity; }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && less(a[l], a[m])) m = l; if (r < a.length && less(a[r], a[m])) m = r; if (m === i) break; [a[i], a[m]] = [a[m], a[i]]; i = m; } }
    return top;
  }
  get size() { return this.a.length; }
}
function less(x, y) { return x.t < y.t || (x.t === y.t && x.s < y.s); }

/* ---------------- battery (one 18650 behind the LILYGO's DW01) ---------------- */
class Battery {
  constructor(o) {
    o = o || {};
    this.mAh = o.mAh || A().battery.mAh;
    this.soc = o.soc !== undefined ? o.soc : 0.9;
    this.tempC = o.tempC !== undefined ? o.tempC : 15;
    this.connected = o.connected !== false;
    this.tripped = false;
    this.currentA = 0;
    this.usedMah = 0;
    this.chargedMah = 0;
  }
  capacity() { const cold = this.tempC < 0 ? 0.7 : this.tempC < 10 ? 0.85 : 1; return this.mAh * cold; }
  ocv() {
    const pts = [[0, 3.0], [0.05, 3.3], [0.1, 3.45], [0.2, 3.6], [0.4, 3.7], [0.6, 3.82], [0.8, 3.97], [1, 4.18]];
    const s = Math.max(0, Math.min(1, this.soc));
    for (let i = 1; i < pts.length; i++) if (s <= pts[i][0]) { const [a, va] = pts[i - 1], [b, vb] = pts[i]; return va + (vb - va) * (s - a) / (b - a); }
    return 4.18;
  }
  terminalV() { return Math.max(0, this.ocv() - this.currentA * A().battery.rIntOhm); }
  drain(mA, dtUs) {
    const mAh = mA * dtUs / 3.6e9;
    this.usedMah += Math.max(0, mAh);
    this.soc = Math.max(0, Math.min(1, this.soc - mAh / this.capacity()));
  }
}
SP.Battery = Battery;

/* ---------------- HC-SR501 ---------------- */
class Pir {
  constructor(world, id, o) {
    this.world = world; this.id = id;
    this.x = o.x || 0; this.y = o.y || 0; this.facing = o.facing || 0;
    this.sens = o.sens !== undefined ? o.sens : 0.4;
    this.delayS = Math.max(A().pir.minDelayS, o.delayS || A().pir.minDelayS);
    this.mode = o.mode || 'H';
    this.out = 0; this.powered = false; this.gndNet = null; this.stuckHigh = false;
    this.endAt = 0; this.blockUntil = 0; this.warmUntil = 0;
    this.pulses = 0; this.falsePulses = 0;
    this.face = o.face || id;
  }
  rangeM() { return A().pir.minRangeM + (A().pir.maxRangeM - A().pir.minRangeM) * this.sens; }
  setPowered(on, gndNet) {
    if (on === this.powered) { this.gndNet = gndNet; return; }
    this.powered = on; this.gndNet = gndNet;
    if (on) {
      const w = this.world;
      this.warmUntil = w.now + A().pir.warmupS * 1e6;
      const n = Math.floor(w.random() * 4);
      for (let i = 0; i < n; i++) w.at(w.now + w.random() * A().pir.warmupS * 1e6, () => this.fire('warm-up'));
      this.scheduleFalse();
    } else { this.out = 0; this.endAt = 0; }
  }
  scheduleFalse() {
    const w = this.world;
    const rate = w.scenario.falseRatePerHour ? w.scenario.falseRatePerHour * (0.3 + this.sens * 1.4) : 0;
    if (!rate) return;
    const dt = -Math.log(1 - w.random()) / rate * 3600e6;
    const token = this.falseToken = (this.falseToken || 0) + 1;
    w.at(w.now + dt, () => { if (this.powered && token === this.falseToken) { this.fire('false (wind / warm leaves)'); this.scheduleFalse(); } });
  }
  sees(a) {
    if (!a.visible) return false;
    const dx = a.x - this.x, dy = a.y - this.y, d = Math.hypot(dx, dy);
    if (d > this.rangeM() * (a.heat || 1)) return false;
    let ang = Math.atan2(dy, dx) * 180 / Math.PI - this.facing;
    ang = ((ang + 540) % 360) - 180;
    return Math.abs(ang) <= A().pir.angleDeg / 2;
  }
  fire(why) {
    if (!this.powered) return;
    const w = this.world;
    if (this.mode === 'L' && (this.out || w.now < this.blockUntil)) return;
    if (this.mode === 'H' && !this.out && w.now < this.blockUntil) return;
    const wasOut = this.out;
    this.out = 1;
    this.endAt = w.now + this.delayS * 1e6;
    if (!wasOut) {
      this.pulses++;
      if (why && why !== 'motion') this.falsePulses++;
      w.emit({ t: w.now, board: this.id, kind: 'pir', detail: 'OUT HIGH — ' + (why || 'motion') });
      w.telemetry.pirPulses.push({ t: w.now, pir: this.id, why: why || 'motion' });
      w.circuitChanged();
    }
    const end = this.endAt;
    w.at(end, () => { if (this.endAt === end && this.out && !this.stuckHigh) { this.out = 0; this.blockUntil = w.now + A().pir.blockS * 1e6; w.emit({ t: w.now, board: this.id, kind: 'pir', detail: 'OUT LOW' }); w.circuitChanged(); } });
  }
  tick() {
    if (!this.powered) return;
    for (const a of this.world.actors) {
      if (!a.moving || !this.sees(a)) continue;
      if (a.still && this.sens < 0.65) continue;          // small movements need high sensitivity (M-06)
      this.fire(a.still ? 'body heat at close range (sensitivity too high)' : 'motion');
      break;
    }
  }
}
SP.Pir = Pir;

/* ---------------- people and animals ---------------- */
class Actor {
  constructor(o) {
    Object.assign(this, { kind: 'person', name: 'Someone', heat: 1, path: [], fidget: 0 }, o);
    this.x = this.path.length ? this.path[0][1] : 0; this.y = this.path.length ? this.path[0][2] : 0;
    this.visible = false; this.moving = false;
  }
  update(tS) {
    const p = this.path;
    if (!p.length || tS < p[0][0] || tS > p[p.length - 1][0]) { this.visible = false; this.moving = false; return; }
    this.visible = true;
    for (let i = 1; i < p.length; i++) {
      if (tS <= p[i][0]) {
        const [t0, x0, y0] = p[i - 1], [t1, x1, y1] = p[i];
        const f = t1 > t0 ? (tS - t0) / (t1 - t0) : 1;
        this.x = x0 + (x1 - x0) * f; this.y = y0 + (y1 - y0) * f;
        this.moving = Math.hypot(x1 - x0, y1 - y0) > 0.05 || !!this.still;
        return;
      }
    }
  }
}
SP.Actor = Actor;

/* ---------------- SIM7600 modem on the LILYGO ---------------- */
class Modem {
  constructor(world, hub, o) {
    this.world = world; this.hub = hub;
    this.state = 'off'; this.baud = A().modem.baud; this.permBaud = A().modem.baud;
    this.echo = true; this.sim = o.sim !== false; this.apnOk = true; this.signal = o.signal !== undefined ? o.signal : 24;
    this.line = ''; this.registered = false; this.http = null; this.download = null; this.pressAt = null;
    this.dataUntil = 0; this.cfun = 1; this.onAt = 0;
    this.history = [];
  }
  setState(s) { if (s === this.state) return; this.state = s; this.history.push({ t: this.world.now, s }); this.world.emit({ t: this.world.now, board: 'modem', kind: 'modem', detail: s }); this.world.circuitChanged(); }
  pinsChanged() {
    const h = this.hub;
    const pressed = h.powered && h.pinDrive(4) === 1;
    const w = this.world;
    if (pressed && this.pressAt === null) this.pressAt = w.now;
    if (!pressed && this.pressAt !== null) {
      const ms = (w.now - this.pressAt) / 1000;
      this.pressAt = null;
      if (this.state === 'off' && ms >= A().modem.pwrOnMinMs) this.powerOn();
      else if ((this.state === 'on' || this.state === 'booting') && ms >= A().modem.pwrOffMinMs) this.powerOff('PWRKEY held ' + (ms / 1000).toFixed(1) + ' s');
      else if (this.state === 'off') w.emit({ t: w.now, board: 'modem', kind: 'modem', detail: `PWRKEY pulse of ${ms.toFixed(0)} ms is too short to start the modem (needs ≥ ${A().modem.pwrOnMinMs} ms)` });
    }
    const flight = h.powered && h.pinDrive(25) === 1;
    if (this.flight !== flight) { this.flight = flight; if (!flight) this.registered = false; else if (this.state === 'on') this.tryRegister(); }
  }
  powerOn() {
    const w = this.world;
    this.setState('booting');
    this.baud = this.permBaud; this.echo = true; this.registered = false; this.http = null; this.download = null; this.cfun = 1;
    const token = this.onToken = (this.onToken || 0) + 1;
    w.at(w.now + A().modem.uartReadyMs * 1000, () => { if (token !== this.onToken || this.state !== 'booting') return; this.setState('on'); this.onAt = w.now; this.say('RDY'); this.tryRegister(); });
  }
  powerOff(why) {
    const w = this.world;
    this.setState('stopping');
    const token = this.onToken = (this.onToken || 0) + 1;
    w.at(w.now + A().modem.cpofMs * 1000, () => { if (token !== this.onToken) return; this.registered = false; this.http = null; this.download = null; this.setState('off'); });
    w.emit({ t: w.now, board: 'modem', kind: 'modem', detail: 'power down: ' + why });
  }
  hubPowerLost() { if (this.state !== 'off') { this.onToken++; this.registered = false; this.setState('off'); } }
  tryRegister() {
    const w = this.world;
    if (this.state !== 'on' || !this.flight || !this.sim || this.cfun !== 1) return;
    const token = this.onToken;
    w.at(w.now + A().modem.registerMs * 1000, () => { if (token === this.onToken && this.state === 'on' && this.flight && this.cfun === 1) { this.registered = true; w.emit({ t: w.now, board: 'modem', kind: 'modem', detail: 'registered on LTE' }); } });
  }
  status() { return this.state === 'on' || this.state === 'stopping' ? 1 : 0; }
  currentMa() {
    switch (this.state) {
      case 'off': return A().modem.offUa / 1000;
      case 'booting': case 'stopping': return A().modem.idleMa + 60;
      case 'on': return this.world.now < this.dataUntil ? A().modem.dataMa : (this.registered ? A().modem.idleMa : A().modem.idleMa + 40);
    }
    return 0;
  }
  transmitting() { return (this.state === 'on' && (this.world.now < this.dataUntil || (!this.registered && this.flight && this.sim))) || this.state === 'booting'; }
  /* bytes arriving from the ESP32 at the ESP32's baud rate */
  rx(bytes, baud) {
    if (this.state !== 'on') return;
    if (Math.abs(baud - this.baud) / this.baud > 0.03) { this.reply(new Uint8Array(Math.max(1, Math.floor(bytes.length / 3))).map(() => Math.floor(this.world.random() * 256)), true); return; }
    if (this.download) {
      const d = this.download;
      const take = bytes.subarray(0, d.remaining);
      d.parts.push(take); d.remaining -= take.length;
      if (d.remaining <= 0) { this.download = null; const body = concat(d.parts); this.http.body = body; this.say('OK'); }
      return;
    }
    for (const b of bytes) {
      const c = String.fromCharCode(b);
      if (this.echo) this.reply(Uint8Array.of(b), true);
      if (c === '\r') { const l = this.line.trim(); this.line = ''; if (l) this.command(l); }   // AT commands end with CR [DS, AT]
      else if (c !== '\n') this.line += c;
      else if (this.line.trim()) this.lfOnly = (this.lfOnly || 0) + 1;
    }
  }
  reply(bytes, raw) {
    const w = this.world, h = this.hub;
    const baud = this.baud;
    const us = bytes.length * 10 * 1e6 / baud;
    const start = Math.max(w.now, this.txBusy || 0);
    this.txBusy = start + us;
    w.at(start + us, () => {
      for (const u of h.uarts.values()) {
        if (!u.begun || u.rx !== 26) continue;
        if (Math.abs(u.baud - baud) / baud > 0.03) h.uartReceive(u, Array.from(bytes, () => Math.floor(w.random() * 256)));
        else h.uartReceive(u, Array.from(bytes));
      }
      w.telemetry.modemBytes += bytes.length;
    });
  }
  say(text) { this.reply(new TextEncoder().encode('\r\n' + text + '\r\n')); }
  command(l) {
    const w = this.world;
    w.telemetry.at.push({ t: w.now, cmd: l });
    const up = l.toUpperCase();
    if (!up.startsWith('AT')) { this.say('ERROR'); return; }
    const c = l.slice(2);
    const C = c.toUpperCase();
    const ok = (pre) => { if (pre) this.say(pre); this.say('OK'); };
    if (C === '') return ok();
    if (C === 'E0') { this.echo = false; return ok(); }
    if (C === 'E1') { this.echo = true; return ok(); }
    if (C === 'I') return ok('Manufacturer: SIMCOM INCORPORATED\r\nModel: SIMCOM_SIM7600E-H\r\n[sim] simulated modem');
    if (C === '+CPIN?') return this.sim ? ok('+CPIN: READY') : this.say('+CME ERROR: SIM not inserted');
    if (C === '+CSQ') return ok(`+CSQ: ${this.registered ? this.signal : 99},99`);
    if (C === '+CREG?' || C === '+CEREG?' || C === '+CGREG?') return ok(`${C.slice(0, -1)}: 0,${this.registered ? 1 : (this.flight && this.sim ? 2 : 0)}`);
    if (C === '+CPSI?') return ok(this.registered ? '+CPSI: LTE,Online,226-01,0x1234,12345678,123,EUTRAN-BAND3,1300,5,5,-85,-1050,-760,15' : '+CPSI: NO SERVICE,Online');
    if (C === '+COPS?') return ok(this.registered ? '+COPS: 0,0,"Sim Network",7' : '+COPS: 0');
    if (C.startsWith('+CGDCONT=')) return ok();
    if (C === '+CGACT=1,1') return this.registered ? ok() : this.say('ERROR');
    if (C === '+CGACT?') return ok(`+CGACT: 1,${this.registered ? 1 : 0}`);
    if (C === '+CFUN?') return ok(`+CFUN: ${this.cfun}`);
    if (C.startsWith('+CFUN=')) { this.cfun = parseInt(C.slice(6), 10); if (this.cfun !== 1) this.registered = false; else this.tryRegister(); return ok(); }
    if (C === '+CPOF') { this.say('OK'); this.powerOff('AT+CPOF'); return; }
    if (C === '+IPR?') return ok('+IPR: ' + this.baud);
    if (C.startsWith('+IPR=')) { const b = parseInt(C.slice(5), 10); this.say('OK'); w.at(w.now + 5000, () => { this.baud = b; }); return; }
    if (C.startsWith('+IPREX=')) { const b = parseInt(C.slice(7), 10); this.say('OK'); w.at(w.now + 5000, () => { this.baud = b; this.permBaud = b; w.telemetry.iprex = true; w.emit({ t: w.now, board: 'modem', kind: 'modem', detail: `baud permanently set to ${b} (AT+IPREX): after every restart the modem now talks at ${b}` }); }); return; }
    if (C === '+CCLK?') { const d = new Date(Date.UTC(2026, 11, 1, 0, 0, Math.floor(w.now / 1e6))); return ok(`+CCLK: "${String(d.getUTCFullYear()).slice(2)}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')},${d.toISOString().slice(11, 19)}+08"`); }
    if (C === '+HTTPINIT') { if (!this.registered) return this.say('ERROR'); if (this.http) return this.say('ERROR'); this.http = { url: null, ctype: 'text/plain', body: new Uint8Array(0) }; return ok(); }
    if (C === '+HTTPTERM') { if (!this.http) return this.say('ERROR'); this.http = null; return ok(); }
    if (C.startsWith('+HTTPPARA=')) {
      if (!this.http) return this.say('ERROR');
      const m = /^\+HTTPPARA="(\w+)","(.*)"$/i.exec(c);
      if (!m) return this.say('ERROR');
      if (m[1].toUpperCase() === 'URL') this.http.url = m[2];
      else if (m[1].toUpperCase() === 'CONTENT') this.http.ctype = m[2];
      return ok();
    }
    if (C.startsWith('+HTTPDATA=')) {
      if (!this.http) return this.say('ERROR');
      const m = /^\+HTTPDATA=(\d+),(\d+)$/.exec(C);
      if (!m) return this.say('ERROR');
      const n = parseInt(m[1], 10), tsec = parseInt(m[2], 10);
      if (n < 1 || n > A().modem.httpMaxBytes || tsec < 10 || tsec > 65535) return this.say('ERROR');
      this.download = { remaining: n, parts: [] };
      this.say('DOWNLOAD');
      const tok = this.download;
      w.at(w.now + tsec * 1e6, () => { if (this.download === tok) { this.download = null; this.say('ERROR'); } });
      return;
    }
    if (C.startsWith('+HTTPACTION=')) {
      if (!this.http || !this.http.url) return this.say('ERROR');
      const method = parseInt(C.slice(12), 10);
      if (!(method >= 0 && method <= 3)) return this.say('ERROR');
      this.say('OK');
      const body = this.http.body, url = this.http.url, ctype = this.http.ctype;
      const air = A().modem.httpMs * 1000 + body.length * 8 / 2e6 * 1e6;
      this.dataUntil = w.now + air;
      w.circuitChanged();
      w.at(w.now + air, () => {
        if (this.state !== 'on') return;
        const res = w.hq.request(method, url, ctype, body);
        this.say(`+HTTPACTION: ${method},${res.status},${res.len}`);
      });
      return;
    }
    this.say('ERROR');
  }
}
function concat(parts) { const n = parts.reduce((a, p) => a + p.length, 0); const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; }
SP.Modem = Modem;

/* ---------------- the HQ server the photos go to ---------------- */
class HQ {
  constructor(world) { this.world = world; this.host = 'hq.night-shift.game'; this.uploads = []; this.heartbeats = []; this.requests = []; }
  request(method, url, ctype, body) {
    const w = this.world;
    const m = /^https?:\/\/([^/:?]+)(?::\d+)?(\/[^?]*)?(\?.*)?$/i.exec(url || '');
    const host = m ? m[1].toLowerCase() : '';
    const path = m ? (m[2] || '/') : '';
    const q = m && m[3] ? Object.fromEntries(new URLSearchParams(m[3].slice(1))) : {};
    const rec = { t: w.now, method, url, host, path, ctype, bytes: body.length };
    this.requests.push(rec);
    if (host !== this.host) { rec.status = 0; w.emit({ t: w.now, board: 'hq', kind: 'http', detail: `${url} — host not reachable (the real modem reports an error code here, AT manual §13.3.2)` }); return { status: 0, len: 0 }; }
    if (method !== 1 || path !== '/upload') { rec.status = 404; return { status: 404, len: 9 }; }
    if (/^image\/jpeg/i.test(ctype)) {
      const img = w.decodeImage(body);
      const up = { t: w.now, query: q, bytes: body.length, ok: !!(img && img.intact), meta: img ? img.meta : null };
      this.uploads.push(up);
      w.emit({ t: w.now, board: 'hq', kind: 'upload', detail: `photo received, ${body.length} bytes, ${up.ok ? 'intact' : 'CORRUPTED'}` + (up.meta && up.meta.actors.length ? ' — shows ' + up.meta.actors.map(a => a.name).join(', ') : '') });
      rec.status = 200;
      return { status: 200, len: 2 };
    }
    const text = new TextDecoder().decode(body);
    this.heartbeats.push({ t: w.now, text, query: q });
    w.emit({ t: w.now, board: 'hq', kind: 'heartbeat', detail: text.slice(0, 160) });
    rec.status = 200;
    return { status: 200, len: 2 };
  }
}
SP.HQ = HQ;

/* ---------------- the world ---------------- */
class World {
  constructor(o) {
    this.now = 0;
    this.sys = o.sys;
    this.rand = SP.rng(o.seed || 7);
    this.heap = new Heap();
    this.boards = new Map();
    this.pirs = new Map();
    this.actors = [];
    this.listeners = [];
    this.scenario = Object.assign({ falseRatePerHour: 0, loss: A().espnowLoss, solarMa: 0 }, o.scenario || {});
    this.battery = o.battery === null ? null : new Battery(o.battery || {});
    this.hubSwitchOn = o.hubSwitchOn !== false;
    this.hq = new HQ(this);
    this.images = new Map();
    this.telemetry = { frames: [], pirPulses: [], uploads: this.hq.uploads, at: [], samples: [], pins: [], modemBytes: 0, overlaps: 0, camOverlaps: 0, trips: 0, events: [], maxA: 0, lowV: 9 };
    this.dirty = false;
    this.lastSampleT = -1e12;
    this.input = new Map();
  }
  random() { return this.rand(); }
  at(t, fn) { this.heap.push(Math.max(t, this.now), fn); }
  emit(e) { this.telemetry.events.push(e); if (this.telemetry.events.length > 20000) this.telemetry.events.splice(0, 5000); for (const l of this.listeners) l(e); }
  addBoard(spec) { const b = new SP.Board(this, spec); this.boards.set(b.id, b); return b; }
  addPir(id, o) { const p = new Pir(this, id, o); this.pirs.set(id, p); return p; }
  addActor(o) { const a = new Actor(o); this.actors.push(a); return a; }
  attachModem(hub, o) { this.modem = new Modem(this, hub, o || {}); return this.modem; }
  setCircuit(def) { this.circuit = new SP.Circuit(this, def); this.circuitChanged(); }
  sysType(name) { const t = this.sys.env.typeNames.get(name); return t.canon; }

  /* ---- circuit and power ---- */
  circuitChanged(b, p) {
    this.dirty = true;
    if (b && p !== undefined) {
      const st = b.pins.get(p);
      const pl = this.telemetry.pins;
      pl.push({ t: this.now, board: b.id, pin: p, level: st ? st.level : null });
      if (pl.length > 60000) pl.splice(0, 20000);
    }
  }
  settle() {
    let guard = 0;
    while (this.dirty && guard++ < 12) {
      this.dirty = false;
      const c = this.circuit;
      if (c) {
        c.solve();
        for (const p of c.parts.values()) {
          if (p.type === 'xiao' || p.type === 'lilygo') {
            const b = this.boards.get(p.board || p.id);
            if (b) {
              const on = c.boardSupply(p, c.S);
              if (on !== b.powered) b.setPower(on, on ? (b.usb ? 'USB' : 'battery') : 'supply removed');
            }
          }
          if (p.type === 'hcsr501') {
            const pir = this.pirs.get(p.id);
            if (!pir) continue;
            const vcc = c.powerAt(p.id, 'VCC');
            const gnd = c.netOf(p.id, 'GND');
            const on = !!(vcc && vcc.v >= 3.0 && vcc.gnd === gnd);
            pir.setPowered(on, vcc ? vcc.gnd : null);
            const h = c.S.get(c.netOf(p.id, 'H'));
            const fed = !!(h && (h.power || h.drv.some(d => d.level === 1)));
            if (fed && on && !pir.stuckHigh) { pir.stuckHigh = true; pir.out = 1; this.dirty = true; }
            if (!fed && pir.stuckHigh) { pir.stuckHigh = false; pir.out = 0; this.dirty = true; }
          }
        }
      }
      for (const b of this.boards.values()) {
        if (!c || !this.inCircuit(b)) { const on = !!(b.usb || b.externalPower); if (on !== b.powered) b.setPower(on, on ? 'USB' : 'unplugged'); }
      }
      if (this.modem) { if (!this.modem.hub.powered) this.modem.hubPowerLost(); else this.modem.pinsChanged(); }
      for (const b of this.boards.values()) if (b.state === 'sleep') b.checkLevelWake();
    }
    this.checkPower();
  }
  inCircuit(b) { if (!this.circuit) return false; for (const p of this.circuit.parts.values()) if ((p.type === 'xiao' || p.type === 'lilygo') && (p.board || p.id) === b.id) return true; return false; }
  partFor(b, gpio) {
    if (!this.circuit) return null;
    for (const p of this.circuit.parts.values()) {
      if ((p.type !== 'xiao' && p.type !== 'lilygo') || (p.board || p.id) !== b.id) continue;
      const g = SP.PARTS[p.type].gpio;
      for (const [pin, n] of Object.entries(g)) if (n === gpio) return { part: p, pin, gnd: this.circuit.netOf(p.id, 'GND') };
    }
    return null;
  }
  readPin(b, gpio, quiet) {
    if (b.model === 'lilygo') {
      if (gpio === 34) return this.modem ? this.modem.status() : 0;
      if (gpio === 26 || gpio === 33) return 1;
      if (gpio === 35 || gpio === 36) return this.pinVoltage(b, gpio) > 1.65 ? 1 : 0;
    }
    const own = b.pinDrive(gpio);
    const pull = b.pinPull(gpio);
    const pf = this.partFor(b, gpio);
    let lv = null;
    if (pf) {
      if (this.dirty) this.settle();
      lv = this.circuit.readLevel(pf.part.id, pf.pin, pf.gnd);
      if (own !== null && lv !== null && own !== lv) lv = own;
    }
    if (lv === null && own !== null) lv = own;
    if (lv === null && pull) lv = pull === 'up' ? 1 : 0;
    if (lv === null) { b.floatReads = (b.floatReads || 0) + 1; if (!quiet) b.warnOnce('float' + gpio, `GPIO${gpio} is floating (nothing drives it and no pull resistor): reads are random`); return this.random() < 0.5 ? 1 : 0; }
    return lv;
  }
  pinVoltage(b, gpio) {
    if (b.model === 'lilygo' && gpio === 35) return this.battery && this.battery.connected && !this.battery.tripped ? this.battery.terminalV() / A().hubAdcRatio : 0;
    if (b.model === 'lilygo' && gpio === 36) return 0;
    const pf = this.partFor(b, gpio);
    if (pf && this.circuit) { if (this.dirty) this.settle(); const v = this.circuit.voltAt(pf.part.id + '.' + pf.pin); if (v !== null) return v; }
    const lv = b.pinDrive(gpio);
    return lv === null ? this.random() * 0.4 : lv * 3.3;
  }
  consoleInput(b, consume) {
    const q = this.input.get(b.id);
    if (!q || !q.length) return consume ? undefined : 0;
    return consume ? q.shift() : q.length;
  }
  typeInto(boardId, text) { const q = this.input.get(boardId) || []; for (const c of new TextEncoder().encode(text)) q.push(c); this.input.set(boardId, q); const b = this.boards.get(boardId); if (b) b.unblockIfReady(); }

  /* ---- current, battery, protection ---- */
  totalMa() {
    let ma = 0;
    for (const b of this.boards.values()) if (!b.usb) ma += b.currentMa();
    for (const p of this.pirs.values()) if (p.powered) ma += A().pir.idleMa;
    if (this.modem && this.modem.hub.powered && !this.modem.hub.usb) ma += this.modem.currentMa();
    return ma;
  }
  peakA() {
    let a = 0;
    for (const b of this.boards.values()) if (!b.usb && b.powered) a += b.camera && b.camera.on ? A().xiao.cameraPeakMa / 1000 : b.currentMa() / 1000;
    if (this.modem && this.modem.transmitting()) a += A().modem.peakMa / 1000;
    return a;
  }
  checkPower() {
    const bat = this.battery;
    if (!bat || !bat.connected) return;
    const nodesOn = Array.from(this.boards.values()).filter(b => b.model === 'xiao' && b.powered && !b.usb);
    const camsCapturing = nodesOn.filter(b => b.camera && b.camera.on).length;
    const modemOn = this.modem && this.modem.state !== 'off';
    const overlap = modemOn && nodesOn.length > 0;
    if (overlap && !this.overlapNow) { this.telemetry.overlaps++; this.emit({ t: this.now, board: 'power', kind: 'overlap', detail: `the modem is on while ${nodesOn.length} camera node${nodesOn.length > 1 ? 's are' : ' is'} powered${camsCapturing ? ', ' + camsCapturing + ' with the camera running' : ' (booting, camera off)'}` }); }
    const camOverlap = modemOn && camsCapturing > 0;
    if (camOverlap && !this.camOverlapNow) this.telemetry.camOverlaps = (this.telemetry.camOverlaps || 0) + 1;
    this.overlapNow = overlap; this.camOverlapNow = camOverlap;
    const peak = this.peakA();
    if (peak > this.telemetry.maxA) this.telemetry.maxA = peak;
    if (!bat.tripped && peak > A().battery.tripA) {
      bat.tripped = true; this.telemetry.trips++;
      this.emit({ t: this.now, board: 'power', kind: 'trip', detail: `${peak.toFixed(2)} A drawn: the battery protection tripped at 3 A and cut everything` });
      this.dirty = true;
      this.at(this.now + 1.5e6, () => { bat.tripped = false; this.emit({ t: this.now, board: 'power', kind: 'trip', detail: 'protection released: power returns, every board cold-boots' }); this.dirty = true; });
    }
    if (!bat.tripped && bat.terminalV() < A().battery.cutoffV + 0.05 && bat.soc < 0.02) { bat.tripped = true; this.emit({ t: this.now, board: 'power', kind: 'empty', detail: 'battery empty: the protection cut off at 2.5 V' }); this.dirty = true; }
  }
  integrate(dtUs) {
    if (dtUs <= 0 || !this.battery) return;
    const ma = this.totalMa();
    this.battery.currentA = ma / 1000;
    let net = ma - (this.solarMa ? this.solarMa(this.now) : 0);
    this.battery.drain(net, dtUs);
    const v = this.battery.terminalV();
    if (v < this.telemetry.lowV) this.telemetry.lowV = v;
    if (this.now - this.lastSampleT > 1e6 || Math.abs(ma - (this.lastMa || 0)) > 5) {
      this.telemetry.samples.push({ t: this.now, ma, v, soc: this.battery.soc });
      if (this.telemetry.samples.length > 30000) this.telemetry.samples.splice(0, 10000);
      this.lastSampleT = this.now; this.lastMa = ma;
    }
  }

  /* ---- radio: ESP-NOW frames between boards ---- */
  radioSend(from, mac, data) {
    const t0 = this.now;
    const air = A().espnowOverheadUs + data.length * A().espnowUsPerByte;
    const ch = from.radio.channel;
    this.at(t0 + air, () => {
      let target = null;
      for (const b of this.boards.values()) if (b !== from && mac && b.mac.every((x, i) => x === mac[i])) { target = b; break; }
      const lost = this.random() < this.scenario.loss;
      let delivered = false, why = '';
      if (!target) why = 'no board has that MAC address';
      else if (!target.powered) why = target.label + ' is off';
      else if (target.state === 'sleep') why = target.label + ' is in deep sleep (radio off)';
      else if (!target.radio.mode) why = target.label + "'s radio is off";
      else if (target.radio.channel !== ch) why = `${target.label} listens on channel ${target.radio.channel}, frame sent on ${ch}`;
      else if (!target.radio.now) why = target.label + ' has not called esp_now_init()';
      else if (lost) why = 'lost in the air';
      else delivered = target.radioReceive(from.mac, data);
      this.telemetry.frames.push({ t: this.now, from: from.id, to: target ? target.id : '?', len: data.length, type: data[0], ok: delivered, why });
      if (this.telemetry.frames.length > 50000) this.telemetry.frames.splice(0, 10000);
      const ok = delivered;
      this.at(this.now + (ok ? 60 : 1800), () => from.sendDone(mac, ok));
      this.dirty = true;
    });
  }

  /* ---- UART between the hub and its modem ---- */
  uartConfigured() {}
  uartSend(b, u, bytes, doneAt) {
    if (this.modem && b === this.modem.hub && u.tx === 27) this.at(doneAt, () => this.modem.rx(bytes, u.baud));
  }

  /* ---- camera images: synthetic JPEGs that remember what they show ---- */
  cameraImage(b, cfg, frameNo) {
    const sizes = { 8: [640, 480, 0.64], 9: [800, 600, 1], 10: [1024, 768, 1.64], 11: [1280, 720, 1.9], 12: [1280, 1024, 2.7], 13: [1600, 1200, 4], 5: [320, 240, 0.25] };
    const [w, h, k] = sizes[cfg.frame_size] || [800, 600, 1];
    const q = Math.max(4, Math.min(63, cfg.jpeg_quality));
    const target = Math.round(A().jpeg.SVGA * k * (12 / q) ** 0.6 * (0.9 + this.random() * 0.2));
    const pir = this.pirs.get(b.face || b.id) || null;
    const visible = this.actors.filter(a => a.visible && (!pir || pir.sees(Object.assign({}, a, { visible: true })) || Math.hypot(a.x - (pir ? pir.x : 0), a.y - (pir ? pir.y : 0)) < 8)).map(a => ({ name: a.name, kind: a.kind, x: +a.x.toFixed(1), y: +a.y.toFixed(1) }));
    const meta = { node: b.id, face: b.face || b.id, t: Math.round(this.now / 1000), frame: frameNo, dark: frameNo < 2, actors: visible, w, h };
    const head = new TextEncoder().encode('NSIMG' + JSON.stringify(meta) + '\0');
    const bytes = new Uint8Array(Math.max(target, head.length + 64));
    bytes.set([0xff, 0xd8, 0xff, 0xe0], 0);
    bytes.set(head, 4);
    const r = SP.rng((this.now % 1e9) + frameNo * 7919 + 1);
    for (let i = 4 + head.length; i < bytes.length - 2; i++) bytes[i] = Math.floor(r() * 256);
    bytes[bytes.length - 2] = 0xff; bytes[bytes.length - 1] = 0xd9;
    const key = crc32(bytes);
    this.images.set(key, meta);
    (this.telemetry.captures = this.telemetry.captures || []).push({ t: this.now, node: b.id, bytes: bytes.length, actors: visible.length, dark: meta.dark, meta });
    if (this.telemetry.captures.length > 400) this.telemetry.captures.splice(0, 100);
    return { bytes, w, h };
  }
  decodeImage(bytes) {
    if (bytes.length < 16 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    const key = crc32(bytes);
    const meta = this.images.get(key);
    if (meta) return { intact: true, meta };
    let end = 4; while (end < Math.min(bytes.length, 2000) && bytes[end] !== 0) end++;
    try { const m = JSON.parse(new TextDecoder().decode(bytes.subarray(9, end))); return { intact: false, meta: m }; } catch (e) { return { intact: false, meta: null }; }
  }

  /* ---- time ---- */
  scheduleTicks(fromS, toS, stepS) {
    for (let t = fromS; t <= toS; t += stepS) this.at(t * 1e6, () => { const ts = this.now / 1e6; for (const a of this.actors) a.update(ts); for (const p of this.pirs.values()) p.tick(); });
  }
  nextTime() {
    let t = this.heap.peek();
    for (const b of this.boards.values()) if (b.state === 'run' && b.gen && b.resumeAt < t) t = b.resumeAt;
    return t;
  }
  runUntil(tEnd, budgetMs) {
    const clock = typeof performance !== 'undefined' ? performance : Date;
    const t0 = clock.now();
    if (this.dirty) this.settle();
    for (let guard = 0; ; guard++) {
      const next = this.nextTime();
      const t = Math.min(next, tEnd);
      if (t > this.now) { this.integrate(t - this.now); this.now = t; }
      if (next > tEnd) return true;
      while (this.heap.peek() <= this.now) { this.heap.pop().fn(); if (this.dirty) this.settle(); }
      for (const b of this.boards.values()) {
        if (b.state === 'run' && b.gen && b.resumeAt <= this.now) { b.run(); if (this.dirty) this.settle(); }
      }
      if (this.dirty) this.settle();
      if ((guard & 63) === 0 && budgetMs !== undefined && clock.now() - t0 > budgetMs) return false;
    }
  }
}
function crc32(bytes) {
  let c = ~0 >>> 0;
  for (let i = 0; i < bytes.length; i++) { c ^= bytes[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
  return (~c) >>> 0;
}
SP.crc32 = crc32;
SP.World = World;
})(typeof globalThis !== 'undefined' ? globalThis : this);
