/* Night Shift — one simulated ESP32 board (XIAO ESP32-S3 Sense or LILYGO T-SIM7600E-H).
   Figures are labelled in sim/assumptions.js; this file only uses them. */
(function (G) {
'use strict';
const SP = G.SP;
const Fault = SP.Fault;
const ERR = SP.ERR;
const A = () => SP.ASSUME;

const CHIPS = {
  xiao: {
    chipName: 'ESP32-S3', model: 'xiao', chipModel: 'ESP32-S3',
    gpios: [...Array(22).keys(), ...Array.from({ length: 23 }, (_, i) => i + 26)],
    rtc: [...Array(22).keys()],
    inputOnly: [],
    flashPins: [26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37],
    strapping: [0, 3, 45, 46],
    ext1Modes: [1, 2, 0],
    usbNative: true,
    layout: { rodata: { base: 0x3c010000, size: 0x40000 }, data: { base: 0x3fc90000, size: 0x30000 }, rtc: { base: 0x50000000, size: 0x2000 }, stack: { base: 0x3fcd0000, size: 8192 }, cbstack: { base: 0x3fcd4000, size: 4096 }, temp: { base: 0x3fcd8000, size: 0x10000 }, heap: { base: 0x3fce8000, size: 0x30000 }, psram: { base: 0x3d000000, size: 0x800000 }, sys: { base: 0x3fc8ff00, size: 256 } },
    defines: { CONFIG_IDF_TARGET_ESP32S3: '1', ARDUINO_XIAO_ESP32S3: '1' },
  },
  lilygo: {
    chipName: 'ESP32 (WROVER module)', model: 'lilygo', chipModel: 'ESP32-D0WD',
    gpios: [0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 39],
    rtc: [36, 37, 38, 39, 34, 35, 32, 33, 25, 26, 4, 0, 2, 15, 13, 12, 14, 27],
    inputOnly: [34, 35, 36, 37, 38, 39],
    flashPins: [6, 7, 8, 9, 10, 11, 16, 17],
    strapping: [0, 2, 5, 12, 15],
    ext1Modes: [1, 0],
    usbNative: false,
    layout: { rodata: { base: 0x3f400000, size: 0x40000 }, data: { base: 0x3ffb0000, size: 0x30000 }, rtc: { base: 0x50000000, size: 0x2000 }, stack: { base: 0x3ffe0000, size: 8192 }, cbstack: { base: 0x3ffe4000, size: 4096 }, temp: { base: 0x3ffe8000, size: 0x10000 }, heap: { base: 0x3ff80000, size: 0x30000 }, psram: { base: 0x3f800000, size: 0x400000 }, sys: { base: 0x3ffaff00, size: 256 } },
    defines: { CONFIG_IDF_TARGET_ESP32: '1', ARDUINO_ESP32_DEV: '1' },
  },
};
SP.CHIPS = CHIPS;
const SYSOBJ = { Serial: 0, WiFi: 16, LittleFS: 32, ESP: 48 };

let fileIds = 1;
let queueIds = 1;

class Board {
  constructor(world, spec) {
    this.world = world;
    this.id = spec.id;
    this.label = spec.label || spec.id;
    this.model = spec.model;
    this.chip = CHIPS[spec.model];
    this.chipModel = this.chip.chipModel;
    this.mac = spec.mac.slice();
    this.port = spec.port;
    this.settings = Object.assign({ board: spec.model === 'xiao' ? 'XIAO_ESP32S3' : 'ESP32 Wrover Module', psram: true, cdc: true }, spec.settings || {});
    this.program = null;
    this.state = 'off';
    this.powered = false;
    this.usb = !!spec.usb;
    this.gen = null;
    this.resumeAt = 0;
    this.blocked = null;
    this.bootAt = 0;
    this.rtcEpoch = 0;
    this.wallOffset = 0;
    this.pins = new Map();
    this.holds = new Map();
    this.isolated = new Set();
    this.deepHold = false;
    this.wake = { ext0: null, ext1: null, timerUs: null };
    this.cause = 0;
    this.ext1Mask = 0n;
    this.radio = this.freshRadio();
    this.nvs = {};
    this.fs = { formatted: false, mounted: false, files: new Map([['/', { dir: true }]]) };
    this.uarts = new Map();
    this.monitor = [];
    this.monitorLine = '';
    this.camera = { on: false, cfg: null, out: 0, count: 0 };
    this.queues = new Map();
    this.atten = new Map();
    this.cpuBusyUntil = 0;
    this.boots = 0;
    this.crashes = [];
    this.events = [];
    this.vm = null;
  }
  freshRadio() { return { mode: 0, channel: 1, now: false, recvCb: 0, sendCb: 0, peers: new Map(), inflight: 0, startedAt: -1e12, txPower: 78 }; }
  get now() { return this.world.now; }
  log(kind, detail) { const e = { t: this.now, board: this.id, kind, detail }; this.events.push(e); this.world.emit(e); }

  /* ---------------- program, power, boot ---------------- */
  flash(program, vm, settings) {
    this.program = program;
    this.vm = vm;
    vm.hw = this;
    Object.assign(this.settings, settings || {});
    vm.board.psramEnabled = !!this.settings.psram;
    this.nvsWipeOnFlash = false;
    if (this.powered) this.reboot('upload');
  }
  setPower(on, why) {
    if (on === this.powered) return;
    this.powered = on;
    if (on) {
      this.rtcEpoch = this.now;
      this.wallOffset = 0;
      this.coldBoot(why || 'power on');
    } else {
      this.log('power-off', why || '');
      this.halt('off');
      this.pins.clear(); this.holds.clear(); this.isolated.clear(); this.deepHold = false;
      this.radio = this.freshRadio();
      this.camera = { on: false, cfg: null, out: 0, count: 0 };
      this.world.circuitChanged(this);
    }
  }
  halt(state) {
    this.state = state;
    this.gen = null;
    this.blocked = null;
    if (this.radio.mode) this.radio = this.freshRadio();
  }
  coldBoot(why) {
    this.cause = 0;
    this.ext1Mask = 0n;
    this.wake = { ext0: null, ext1: null, timerUs: null };
    this.pins.clear(); this.holds.clear(); this.isolated.clear(); this.deepHold = false;
    this.startProgram(false, A().bootColdMs, why);
  }
  reboot(why) {
    this.log('reset', why);
    this.cause = 0;
    this.ext1Mask = 0n;
    this.wake = { ext0: null, ext1: null, timerUs: null };
    this.pins.clear(); this.holds.clear(); this.isolated.clear(); this.deepHold = false;
    this.radio = this.freshRadio();
    this.camera = { on: false, cfg: null, out: 0, count: 0 };
    this.world.circuitChanged(this);
    this.startProgram(false, A().bootColdMs, why);
  }
  startProgram(keepRTC, bootMs, why) {
    this.boots++;
    this.queues = new Map();
    this.uarts = new Map();
    this.monitorLine = '';
    this.radio = this.freshRadio();
    if (!this.program) { this.state = 'idle'; this.log('boot', 'no program'); return; }
    this.state = 'run';
    this.bootAt = this.now + bootMs * 1000;
    this.resumeAt = this.bootAt;
    this.blocked = null;
    const vm = this.vm;
    this.gen = SP.runProgram(vm, this.program, keepRTC);
    this.log('boot', why + (keepRTC ? ' (wake from deep sleep)' : ''));
  }
  initSysObjects(vm) { for (const [name, off] of Object.entries(SYSOBJ)) vm.objs.set(this.chip.layout.sys.base + off, this.sysObjInit(name)); }
  sysObjInit(name) {
    if (name === 'Serial') return this.chip.usbNative && this.settings.cdc ? { kind: 'usb', num: 0 } : { kind: 'uart', num: 0, console: true };
    return { kind: name.toLowerCase() };
  }
  /* Run the main task until it waits. */
  run(budgetUs) {
    if (this.state !== 'run' || !this.gen) return;
    let guard = 0;
    while (this.state === 'run' && this.resumeAt <= this.now && guard++ < 4000) {
      let r;
      const t0 = this.now;
      try { r = this.gen.next(this.pending); this.pending = undefined; }
      catch (e) { this.crash(e); return; }
      if (r.done) { this.state = 'halted'; this.log('halt', 'program ended'); return; }
      const y = r.value || { t: 'run', us: 1 };
      switch (y.t) {
        case 'run': this.resumeAt = Math.max(this.resumeAt, t0) + Math.max(1, y.us); this.busyUs = (this.busyUs || 0) + y.us; break;
        case 'delay': this.resumeAt = this.now + Math.max(1, y.us); break;
        case 'block': this.blocked = y; this.resumeAt = y.until; return;
        case 'deepsleep': this.enterDeepSleep(); return;
        case 'restart': this.log('restart', 'ESP.restart()'); this.reboot('ESP.restart()'); return;
      }
      if (budgetUs !== undefined && this.resumeAt > this.now + budgetUs) return;
    }
  }
  unblockIfReady() {
    if (this.state === 'run' && this.blocked && this.blocked.test && this.blocked.test()) { this.blocked = null; this.resumeAt = this.now; }
  }
  crash(e) {
    if (!(e instanceof Fault)) {
      if (e && e.message && /Maximum call stack/.test(e.message)) e = new Fault('Stack canary watchpoint triggered (loopTask)', 'stack overflow');
      else { this.log('internal-error', String(e && e.stack || e)); this.state = 'crashed'; this.gen = null; return; }
    }
    const line = this.vm && this.vm.line ? this.vm.line : null;
    const where = line ? ` (${line.file}:${line.line})` : '';
    this.crashes.push({ t: this.now, kind: e.kind, detail: e.detail, line });
    const head = /^Stack canary|^Task watchdog|^abort/.test(e.kind) ? (e.kind === 'abort()' ? 'abort() was called' : e.kind) : `Guru Meditation Error: Core  1 panic'ed (${e.kind}). Exception was unhandled.`;
    this.out(`\r\n${head}\r\n[sim] ${e.detail}${where}\r\nRebooting...\r\n`, 'console');
    this.log('crash', e.kind + ': ' + e.detail + where);
    this.state = 'crashed';
    this.gen = null;
    this.world.at(this.now + A().panicRebootMs * 1000, () => { if (this.powered && this.state === 'crashed') this.reboot('panic'); });
  }

  /* ---------------- serial ---------------- */
  out(text, stream) {
    const visible = stream === 'console' ? this.consoleVisible() : true;
    for (const ch of text) {
      if (ch === '\n') { this.pushLine(this.monitorLine, visible); this.monitorLine = ''; }
      else if (ch !== '\r') this.monitorLine += ch;
    }
    if (this.monitorLine.length > 400) { this.pushLine(this.monitorLine, visible); this.monitorLine = ''; }
  }
  pushLine(line, visible) {
    const e = { t: this.now, text: line, hidden: !visible };
    this.monitor.push(e);
    if (this.monitor.length > 4000) this.monitor.splice(0, 1000);
    this.world.emit({ t: this.now, board: this.id, kind: 'serial', detail: line, hidden: !visible });
  }
  consoleVisible() { return this.chip.usbNative ? (this.usb && this.settings.cdc) : this.usb; }
  usbHost() { return this.usb && this.settings.cdc && this.powered; }
  uartObj(o) { const v = o.addr != null ? this.vm.objGet(o.addr, SP.HAL.classes.HardwareSerial.type) : o.value; return v; }
  serialOut(o, text) {
    const v = this.uartObj(o);
    if (v.kind === 'usb') { this.out(text, 'console'); return; }
    if (v.num === 0 && (v.console || !v.user)) { this.out(text, 'console'); return; }
    this.uartTx(v, new TextEncoder().encode(text));
  }
  serialWriteBytes(o, bytes) {
    const v = this.uartObj(o);
    if (v.kind === 'usb' || (v.num === 0 && !v.user)) { this.out(new TextDecoder().decode(bytes), 'console'); return; }
    this.uartTx(v, bytes);
  }
  logPrintf(s) { this.out(s, this.chip.usbNative && this.settings.cdc ? 'uart0' : 'console'); }
  uart(v) {
    let u = this.uarts.get(v.num);
    if (!u) { u = { num: v.num, begun: false, baud: 115200, rx: -1, tx: -1, rxBuf: [] }; this.uarts.set(v.num, u); }
    return u;
  }
  serialBegin(o, args) {
    const v = this.uartObj(o);
    if (v.kind === 'usb' || (v.num === 0 && !v.user)) { if (v.kind !== 'usb') this.consoleBaud = Number(args[0] || 115200); return; }
    const u = this.uart(v);
    u.begun = true;
    u.baud = Number(args[0] || 115200);
    if (args.length >= 4) { u.rx = Number(args[2]); u.tx = Number(args[3]); }
    else { u.rx = -1; u.tx = -1; this.warnOnce('uartpins' + v.num, `HardwareSerial(${v.num}).begin() without pins: UART${v.num} uses its default pins, which are not wired to anything in this scene`); }
    for (const p of [u.rx, u.tx]) if (p >= 0 && !this.chip.gpios.includes(p)) this.warnOnce('uartbad' + p, `UART pin ${p} does not exist on this module`);
    u.rxBuf = [];
    this.world.uartConfigured(this, u);
  }
  serialEnd(o) { const v = this.uartObj(o); if (v.kind === 'uart' && v.user) { const u = this.uart(v); u.begun = false; u.rxBuf = []; } }
  serialBaud(o, b) { const v = this.uartObj(o); if (v.kind === 'uart' && v.user) this.uart(v).baud = Number(b); }
  serialReady(v) { if (v.kind === 'usb') return this.usbHost(); return true; }
  serialAvailable(o) { const v = this.uartObj(o); if (v.kind === 'usb' || !v.user) return this.world.consoleInput(this, false); return this.uart(v).rxBuf.length; }
  serialRead(o) {
    const v = this.uartObj(o);
    if (v.kind === 'usb' || !v.user) { const c = this.world.consoleInput(this, true); return c === undefined ? -1 : c; }
    const u = this.uart(v);
    return u.rxBuf.length ? u.rxBuf.shift() : -1;
  }
  serialPeek(o) { const v = this.uartObj(o); if (v.kind === 'usb' || !v.user) return -1; const u = this.uart(v); return u.rxBuf.length ? u.rxBuf[0] : -1; }
  *serialFlush(o) {
    const v = this.uartObj(o);
    if (v.kind === 'uart' && v.user) { const u = this.uart(v); if (u.txBusyUntil && u.txBusyUntil > this.now) yield { t: 'delay', us: u.txBusyUntil - this.now }; }
    else yield { t: 'run', us: 200 };
  }
  *serialReadUntil(o, term) {
    const v = this.uartObj(o);
    const u = this.uart(v);
    let s = '';
    const deadline = this.now + 1000000;
    for (;;) {
      while (u.rxBuf.length) { const c = u.rxBuf.shift(); if (c === term) return s; s += String.fromCharCode(c); }
      if (this.now >= deadline) return s;
      yield { t: 'block', until: deadline, test: () => u.rxBuf.length > 0 };
    }
  }
  uartTx(v, bytes) {
    const u = this.uart(v);
    if (!u.begun) { this.warnOnce('uartnb' + v.num, `writing to UART${v.num} before begin(): nothing is sent`); return; }
    const us = bytes.length * 10 * 1e6 / u.baud;
    const start = Math.max(this.now, u.txBusyUntil || 0);
    u.txBusyUntil = start + us;
    this.world.uartSend(this, u, bytes, start + us);
  }
  uartReceive(u, bytes) { u.rxBuf.push(...bytes); if (u.rxBuf.length > 4096) u.rxBuf.splice(0, u.rxBuf.length - 4096); this.unblockIfReady(); }
  warnOnce(key, msg) { if (this.vm) this.vm.warnOnce(key, msg); }

  /* ---------------- GPIO ---------------- */
  checkPin(p) {
    p = Number(p);
    if (this.chip.flashPins.includes(p)) throw new Fault('IllegalInstruction', `GPIO${p} is wired to the flash/PSRAM chip inside the module — using it crashes the board`);
    if (!this.chip.gpios.includes(p)) { this.warnOnce('nopin' + p, `GPIO${p} does not exist on the ${this.chip.chipName} of this board: the call does nothing`); return false; }
    return true;
  }
  pinMode(p, mode) {
    if (!this.checkPin(p)) return;
    p = Number(p);
    if (this.isolated.has(p)) this.isolated.delete(p);
    const out = (mode & 0x02) !== 0;
    if (out && this.chip.inputOnly.includes(p)) { this.warnOnce('io' + p, `GPIO${p} is input-only: pinMode(${p}, OUTPUT) has no effect`); }
    const pull = mode === 0x05 ? 'up' : mode === 0x09 ? 'down' : null;
    if (pull && this.chip.inputOnly.includes(p)) this.warnOnce('nopull' + p, `GPIO${p} has no internal pull resistors: INPUT_PULL${pull.toUpperCase()} does nothing (use an external resistor)`);
    const st = this.pins.get(p) || { level: 0 };
    st.mode = out && !this.chip.inputOnly.includes(p) ? 'out' : 'in';
    st.pull = this.chip.inputOnly.includes(p) ? null : pull;
    if (this.holds.has(p)) { /* held pins keep their state until gpio_hold_dis */ }
    else this.pins.set(p, st);
    this.world.circuitChanged(this);
  }
  digitalWrite(p, v) {
    if (!this.checkPin(p)) return;
    p = Number(p);
    if (this.holds.has(p)) return;
    const st = this.pins.get(p);
    if (!st || st.mode !== 'out') { this.warnOnce('dw' + p, `digitalWrite(${p}, ...) on a pin that is not an OUTPUT: call pinMode(${p}, OUTPUT) first`); if (!st) return; if (st.mode !== 'out') return; }
    const lv = v ? 1 : 0;
    if (st.level !== lv) { st.level = lv; this.world.circuitChanged(this, p); }
  }
  pinDrive(p) {
    if (!this.powered) return null;
    if (this.isolated.has(p)) return null;
    if (this.holds.has(p)) return this.holds.get(p);
    if (this.state === 'sleep') return null;
    const st = this.pins.get(p);
    if (st && st.mode === 'out') return st.level ? 1 : 0;
    return null;
  }
  pinPull(p) {
    if (!this.powered || this.isolated.has(p)) return null;
    const st = this.pins.get(p);
    if (this.state === 'sleep') return st && st.rtcPull ? st.rtcPull : (st && this.holds.has(p) ? st.pull : null);
    return st ? (st.rtcPull || st.pull) : null;
  }
  digitalRead(p) {
    if (!this.checkPin(p)) return 0;
    return this.world.readPin(this, Number(p));
  }
  setAttenuation(p, a) { if (p === null) this.atten.set('all', a); else this.atten.set(Number(p), a); }
  setResolution(b) { this.adcBits = Number(b); }
  analogReadMilliVolts(p) {
    if (!this.checkPin(p)) return 0;
    p = Number(p);
    const att = this.atten.has(p) ? this.atten.get(p) : (this.atten.has('all') ? this.atten.get('all') : 3);
    const range = [950, 1250, 1750, 3100][att];
    const v = this.world.pinVoltage(this, p);
    const noise = (this.world.random() - 0.5) * 2 * A().adcNoiseMv;
    let mv = Math.max(0, Math.min(range, v * 1000 + noise));
    if (att === 3 && mv < 150) mv = 150 * (mv / 150);
    return Math.round(mv) >>> 0;
  }
  analogRead(p) { const mv = this.analogReadMilliVolts(p); return Math.min(4095, Math.round(mv / 3100 * 4095)); }

  /* ---------------- time ---------------- */
  bootUs() { return Math.max(0, this.now - this.bootAt); }
  wallUs() { return this.now - this.rtcEpoch + this.wallOffset; }
  setWallUs(us) { this.wallOffset = us - (this.now - this.rtcEpoch); }
  random() { return this.world.random(); }

  /* ---------------- sleep and wake ---------------- */
  isRtcPin(p) { return this.chip.rtc.includes(Number(p)); }
  rtcCheck(p) { return this.isRtcPin(p) ? ERR.ESP_OK : ERR.ESP_ERR_INVALID_ARG; }
  wakeCause() { return this.cause; }
  ext1Status() { return this.ext1Mask; }
  enableExt0(p, level) {
    p = Number(p);
    if (!this.isRtcPin(p)) { this.out(`E (sleep) GPIO${p} is not an RTC IO: it cannot wake the chip\r\n`, 'uart0'); return ERR.ESP_ERR_INVALID_ARG; }
    if (this.wake.ext1 && this.model === 'lilygo') { /* allowed together on ESP32 */ }
    this.wake.ext0 = { pin: p, level: Number(level) ? 1 : 0 };
    return ERR.ESP_OK;
  }
  enableExt1(mask, mode) {
    mask = BigInt(mask);
    mode = Number(mode);
    const pins = [];
    for (let i = 0; i < 64; i++) if ((mask >> BigInt(i)) & 1n) pins.push(i);
    if (!pins.length) return ERR.ESP_ERR_INVALID_ARG;
    for (const p of pins) if (!this.isRtcPin(p)) { this.out(`E (sleep) GPIO${p} is not an RTC IO: it cannot be used for EXT1 wake-up\r\n`, 'uart0'); return ERR.ESP_ERR_INVALID_ARG; }
    if (this.model === 'lilygo' && mode === 2) { this.out(`E (sleep) ESP_EXT1_WAKEUP_ANY_LOW is not supported on the classic ESP32\r\n`, 'uart0'); return ERR.ESP_ERR_INVALID_ARG; }
    if (this.model === 'xiao' && mode === 0) mode = 2;
    this.wake.ext1 = { pins, mode };
    return ERR.ESP_OK;
  }
  enableTimerWake(us) { this.wake.timerUs = Number(us); return ERR.ESP_OK; }
  disableWake(src) {
    src = Number(src);
    if (src === 1) this.wake = { ext0: null, ext1: null, timerUs: null };
    else if (src === 2) this.wake.ext0 = null;
    else if (src === 3) this.wake.ext1 = null;
    else if (src === 4) this.wake.timerUs = null;
    return ERR.ESP_OK;
  }
  gpioHold(p, on) {
    p = Number(p);
    if (!this.chip.gpios.includes(p)) return ERR.ESP_ERR_INVALID_ARG;
    if (on) { const st = this.pins.get(p); this.holds.set(p, st && st.mode === 'out' ? (st.level ? 1 : 0) : null); }
    else this.holds.delete(p);
    this.world.circuitChanged(this);
    return ERR.ESP_OK;
  }
  deepSleepHold(on) { this.deepHold = !!on; }
  rtcIsolate(p) {
    p = Number(p);
    if (!this.isRtcPin(p)) return ERR.ESP_ERR_INVALID_ARG;
    this.isolated.add(p);
    this.world.circuitChanged(this);
    return ERR.ESP_OK;
  }
  rtcPull(p, kind, en) {
    p = Number(p);
    if (!this.isRtcPin(p)) return ERR.ESP_ERR_INVALID_ARG;
    if (this.chip.inputOnly.includes(p)) { this.warnOnce('rtcpull' + p, `GPIO${p} has no pull resistors (input-only pad)`); return ERR.ESP_OK; }
    const st = this.pins.get(p) || { mode: 'in', level: 0 };
    st.rtcPull = en ? kind : (st.rtcPull === kind ? null : st.rtcPull);
    this.pins.set(p, st);
    this.world.circuitChanged(this);
    return ERR.ESP_OK;
  }
  enterDeepSleep() {
    this.gen = null;
    this.blocked = null;
    this.radio = this.freshRadio();
    this.camera = { on: false, cfg: null, out: 0, count: 0 };
    for (const p of Array.from(this.holds.keys())) {
      const rtcOk = this.isRtcPin(p);
      if (!rtcOk && !this.deepHold) this.holds.delete(p);
    }
    this.state = 'sleep';
    this.sleptAt = this.now;
    this.log('deep-sleep', this.describeWake());
    this.world.circuitChanged(this);
    if (this.wake.timerUs !== null) {
      const token = this.sleptAt;
      this.world.at(this.now + this.wake.timerUs, () => { if (this.state === 'sleep' && this.sleptAt === token) this.wakeUp(4, 0n); });
    }
    if (!this.wake.ext0 && !this.wake.ext1 && this.wake.timerUs === null) this.log('sleep-forever', 'no wake source: only a reset or a power cycle will wake it');
    this.checkLevelWake();
  }
  describeWake() {
    const w = [];
    if (this.wake.ext0) w.push(`EXT0 GPIO${this.wake.ext0.pin}=${this.wake.ext0.level ? 'HIGH' : 'LOW'}`);
    if (this.wake.ext1) w.push(`EXT1 [${this.wake.ext1.pins.join(',')}] ${['ALL_LOW', 'ANY_HIGH', 'ANY_LOW'][this.wake.ext1.mode]}`);
    if (this.wake.timerUs !== null) w.push(`timer ${(this.wake.timerUs / 1e6).toFixed(1)} s`);
    return w.length ? 'wake on ' + w.join(' + ') : 'no wake source';
  }
  checkLevelWake() {
    if (this.state !== 'sleep') return;
    const w = this.wake;
    if (w.ext0 && this.world.readPin(this, w.ext0.pin, true) === w.ext0.level) { this.wakeUp(2, 0n); return; }
    if (w.ext1) {
      const lv = w.ext1.pins.map(p => this.world.readPin(this, p, true));
      let hit = false, mask = 0n;
      if (w.ext1.mode === 1) { w.ext1.pins.forEach((p, i) => { if (lv[i] === 1) { hit = true; mask |= 1n << BigInt(p); } }); }
      else if (w.ext1.mode === 2) { w.ext1.pins.forEach((p, i) => { if (lv[i] === 0) { hit = true; mask |= 1n << BigInt(p); } }); }
      else if (w.ext1.mode === 0) { hit = lv.every(x => x === 0); if (hit) w.ext1.pins.forEach(p => { mask |= 1n << BigInt(p); }); }
      if (hit) this.wakeUp(3, mask);
    }
  }
  wakeUp(cause, mask) {
    if (this.state !== 'sleep') return;
    this.cause = cause;
    this.ext1Mask = mask;
    this.wakes = (this.wakes || 0) + 1;
    this.log('wake', ['', '', 'EXT0', 'EXT1', 'timer'][cause] + (mask ? ' mask 0x' + mask.toString(16) : ''));
    this.wake = { ext0: null, ext1: null, timerUs: null };
    this.isolated.clear();
    this.startProgram(true, A().bootWakeMs, 'deep-sleep wake');
  }

  /* ---------------- Wi-Fi and ESP-NOW ---------------- */
  *wifiMode(m) {
    m = Number(m);
    const was = this.radio.mode;
    this.radio.mode = m;
    if (m && !was) { this.radio.startedAt = this.now; this.radio.channel = 1; this.log('wifi', 'radio on'); yield { t: 'delay', us: A().wifiStartMs * 1000 }; }
    if (!m && was) { this.radio.now = false; this.radio.peers.clear(); this.log('wifi', 'radio off'); }
    return 1;
  }
  wifiSetChannel(ch) {
    ch = Number(ch);
    if (!this.radio.mode) { this.out('E (wifi) WiFi is not started: call WiFi.mode(WIFI_STA) before setting the channel\r\n', 'uart0'); this.warnOnce('chan', 'channel set before the Wi-Fi radio was started: it did not take effect'); return ERR.ESP_ERR_INVALID_STATE; }
    if (ch < 1 || ch > 13) return ERR.ESP_ERR_INVALID_ARG;
    this.radio.channel = ch;
    return ERR.ESP_OK;
  }
  wifiChannel() { return this.radio.mode ? this.radio.channel : 0; }
  wifiMacString() {
    if (!this.radio.mode || this.now - this.radio.startedAt < A().macReadyMs * 1000) return '00:00:00:00:00:00';
    return this.mac.map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(':');
  }
  wifiTxPower(p) { this.radio.txPower = Number(p); return 1; }
  nowInit() {
    if (!this.radio.mode) { this.out('E (espnow) Wi-Fi is not started: call WiFi.mode(WIFI_STA) first\r\n', 'uart0'); return ERR.ESP_ERR_ESPNOW_NOT_INIT; }
    this.radio.now = true;
    return ERR.ESP_OK;
  }
  nowDeinit() { this.radio.now = false; this.radio.peers.clear(); this.radio.recvCb = 0; this.radio.sendCb = 0; return ERR.ESP_OK; }
  nowRegister(kind, f) { if (!this.radio.now) return ERR.ESP_ERR_ESPNOW_NOT_INIT; if (kind === 'recv') this.radio.recvCb = f; else this.radio.sendCb = f; return ERR.ESP_OK; }
  readMac(ptr) { return Array.from(this.vm.mem.bytes(ptr, 6)); }
  macKey(m) { return m.map(b => b.toString(16).padStart(2, '0')).join(':'); }
  nowAddPeer(ptr) {
    if (!this.radio.now) return ERR.ESP_ERR_ESPNOW_NOT_INIT;
    if (!ptr) return ERR.ESP_ERR_ESPNOW_ARG;
    const st = this.world.sysType('esp_now_peer_info_t');
    const f = n => st.fields.find(x => x.name === n).offset;
    const mac = Array.from(this.vm.mem.bytes(ptr + f('peer_addr'), 6));
    const ch = this.vm.mem.read(ptr + f('channel'), 1, false);
    const enc = this.vm.mem.read(ptr + f('encrypt'), 1, false);
    const key = this.macKey(mac);
    if (this.radio.peers.has(key)) return ERR.ESP_ERR_ESPNOW_EXIST;
    if (this.radio.peers.size >= 20) return ERR.ESP_ERR_ESPNOW_FULL;
    if (ch !== 0 && this.radio.mode && ch !== this.radio.channel) this.warnOnce('peerch', `peer added on channel ${ch} but this radio is on channel ${this.radio.channel}: frames go out on channel ${this.radio.channel}`);
    this.radio.peers.set(key, { mac, channel: ch, encrypt: !!enc });
    return ERR.ESP_OK;
  }
  nowDelPeer(ptr) { const k = this.macKey(this.readMac(ptr)); return this.radio.peers.delete(k) ? ERR.ESP_OK : ERR.ESP_ERR_ESPNOW_NOT_FOUND; }
  nowIsPeer(ptr) { return this.radio.peers.has(this.macKey(this.readMac(ptr))); }
  *nowSend(macPtr, dataPtr, len) {
    len = Number(len);
    if (!this.radio.now) return ERR.ESP_ERR_ESPNOW_NOT_INIT;
    if (len > 250 || len < 0) return ERR.ESP_ERR_ESPNOW_ARG;
    const mac = macPtr ? this.readMac(macPtr) : null;
    if (mac && !this.radio.peers.has(this.macKey(mac))) return ERR.ESP_ERR_ESPNOW_NOT_FOUND;
    if (this.radio.inflight >= A().espnowQueue) return ERR.ESP_ERR_ESPNOW_NO_MEM;
    const data = this.vm.mem.bytes(dataPtr, len);
    this.radio.inflight++;
    yield { t: 'run', us: 120 };
    this.world.radioSend(this, mac, data);
    return ERR.ESP_OK;
  }
  radioListening() { return this.powered && this.state === 'run' && this.radio.mode !== 0 && this.radio.now; }
  sendDone(mac, ok) {
    this.radio.inflight = Math.max(0, this.radio.inflight - 1);
    if (!this.radioListening() || !this.radio.sendCb) return;
    const vm = this.vm;
    const st = this.world.sysType('wifi_tx_info_t');
    const info = vm.tempAlloc(st.size + 16);
    const macA = info + st.size;
    vm.mem.setBytes(macA, Uint8Array.from(mac || [255, 255, 255, 255, 255, 255]));
    vm.mem.fill(info, st.size, 0);
    vm.mem.write(info + st.fields.find(f => f.name === 'des_addr').offset, 4, macA);
    this.callback(this.radio.sendCb, [info, ok ? 0 : 1], 'send callback');
  }
  radioReceive(src, data) {
    if (!this.radioListening()) return false;
    if (this.radio.recvCb) {
      const vm = this.vm;
      const st = this.world.sysType('esp_now_recv_info_t');
      const info = vm.tempAlloc(st.size + 12 + data.length + 8);
      const srcA = info + st.size, dstA = srcA + 6, dataA = dstA + 6;
      vm.mem.setBytes(srcA, Uint8Array.from(src));
      vm.mem.setBytes(dstA, Uint8Array.from(this.mac));
      vm.mem.setBytes(dataA, data);
      vm.mem.fill(info, st.size, 0);
      vm.mem.write(info + st.fields.find(f => f.name === 'src_addr').offset, 4, srcA);
      vm.mem.write(info + st.fields.find(f => f.name === 'des_addr').offset, 4, dstA);
      this.callback(this.radio.recvCb, [info, dataA, data.length], 'receive callback');
    }
    return true;
  }
  callback(fn, args, what) {
    try {
      const r = this.vm.runCallback(fn, args);
      this.busyUs = (this.busyUs || 0) + (r.us || 0);
      this.cbCount = (this.cbCount || 0) + 1;
    } catch (e) { this.crash(e); return; }
    this.unblockIfReady();
    this.world.circuitChanged(this);
  }

  /* ---------------- FreeRTOS queues ---------------- */
  queueCreate(len, size) {
    const id = 0x3ffc0000 + (queueIds++) * 64;
    this.queues.set(id, { len: Number(len), size: Number(size), items: [] });
    return id >>> 0;
  }
  q(id) { const Q = this.queues.get(id); if (!Q) throw new Fault('LoadProhibited', 'queue handle is not valid (was xQueueCreate called? did it fail?)'); return Q; }
  *queueSend(id, item, ticks) {
    const Q = this.q(id);
    const deadline = this.now + Number(ticks) * 1000;
    for (;;) {
      if (Q.items.length < Q.len) { Q.items.push(this.vm.mem.bytes(item, Q.size)); this.unblockIfReady(); return 1; }
      if (this.now >= deadline || !ticks) { this.qDrops = (this.qDrops || 0) + 1; return 0; }
      yield { t: 'block', until: deadline, test: () => Q.items.length < Q.len };
    }
  }
  *queueReceive(id, buf, ticks) {
    const Q = this.q(id);
    ticks = Number(ticks);
    const deadline = ticks === 0xffffffff ? Infinity : this.now + ticks * 1000;
    for (;;) {
      if (Q.items.length) { this.vm.mem.setBytes(buf, Q.items.shift()); return 1; }
      if (this.now >= deadline || !ticks) return 0;
      yield { t: 'block', until: deadline, test: () => Q.items.length > 0 };
    }
  }
  queueCount(id) { return this.q(id).items.length; }

  /* ---------------- NVS (Preferences) — survives power loss ---------------- */
  prefsBegin(p, ns, ro) {
    if (ns.length > 15) { this.out(`[E][Preferences.cpp] begin(): namespace "${ns}" is longer than 15 characters\r\n`, 'console'); return 0; }
    if (!this.nvs[ns] && ro) { p.ns = null; return 0; }
    if (!this.nvs[ns]) this.nvs[ns] = {};
    p.ns = ns; p.ro = ro;
    return 1;
  }
  prefsGet(p, key, kind) {
    if (!p.ns) { this.warnOnce('prefsns', 'Preferences used before begin(): the read returns the default'); return undefined; }
    const e = this.nvs[p.ns][key];
    if (!e) return undefined;
    if (e.kind !== kind) { this.warnOnce('prefskind' + key, `Preferences key "${key}" was saved as ${e.kind} but read as ${kind}: the read returns the default`); return undefined; }
    return e.v;
  }
  prefsHas(p, key) { return !!(p.ns && this.nvs[p.ns][key]); }
  *prefsPut(p, key, kind, v, size) {
    if (!p.ns) { this.warnOnce('prefsns2', 'Preferences used before begin(): nothing was saved'); return 0; }
    if (p.ro) { this.warnOnce('prefsro', 'Preferences opened read-only: nothing was saved'); return 0; }
    if (key.length > 15) { this.out(`[E][Preferences.cpp] put: key "${key}" is longer than 15 characters\r\n`, 'console'); return 0; }
    yield { t: 'run', us: A().nvsWriteUs };
    this.nvs[p.ns][key] = { kind, v };
    this.flashWrites = (this.flashWrites || 0) + 1;
    return size;
  }
  *prefsClear(p) { if (!p.ns || p.ro) return 0; yield { t: 'run', us: A().nvsWriteUs }; this.nvs[p.ns] = {}; return 1; }
  *prefsRemove(p, key) { if (!p.ns || p.ro) return 0; yield { t: 'run', us: A().nvsWriteUs }; return delete this.nvs[p.ns][key] ? 1 : 0; }

  /* ---------------- LittleFS — survives power loss ---------------- */
  *fsBegin(format) {
    if (this.fs.mounted) return 1;
    yield { t: 'run', us: A().fsMountUs };
    if (!this.fs.formatted) {
      if (!format) { this.out('[E][LittleFS.cpp] mount failed: the partition has no file system yet. Call LittleFS.begin(true) to format it.\r\n', 'console'); return 0; }
      yield { t: 'run', us: A().fsFormatUs };
      this.fs.formatted = true;
      this.fs.files = new Map([['/', { dir: true }]]);
    }
    this.fs.mounted = true;
    return 1;
  }
  fsEnd() { this.fs.mounted = false; }
  *fsFormat() { yield { t: 'run', us: A().fsFormatUs }; this.fs.formatted = true; this.fs.files = new Map([['/', { dir: true }]]); return 1; }
  norm(path) { if (!path.startsWith('/')) path = '/' + path; return path.length > 1 ? path.replace(/\/+$/, '') : path; }
  fsReady() { if (!this.fs.mounted) { this.warnOnce('fsnm', 'LittleFS used before LittleFS.begin(): every call fails'); return false; } return true; }
  fsBlocks() {
    let n = 2;
    for (const [, f] of this.fs.files) n += f.dir ? 1 : 1 + Math.ceil((f.data ? f.data.length : 0) / 4096);
    return n;
  }
  fsTotal() { return A().fsBytes; }
  fsUsed() { return Math.min(A().fsBytes, this.fsBlocks() * 4096); }
  fsExists(path) { return this.fsReady() && this.fs.files.has(this.norm(path)); }
  fsMkdir(path) {
    if (!this.fsReady()) return false;
    path = this.norm(path);
    if (this.fs.files.has(path)) return this.fs.files.get(path).dir;
    this.ensureParents(path);
    this.fs.files.set(path, { dir: true });
    return true;
  }
  fsRmdir(path) { if (!this.fsReady()) return false; path = this.norm(path); for (const k of this.fs.files.keys()) if (k.startsWith(path + '/')) return false; return this.fs.files.delete(path); }
  ensureParents(path) { const parts = path.split('/').filter(Boolean); let p = ''; for (let i = 0; i < parts.length - 1; i++) { p += '/' + parts[i]; if (!this.fs.files.has(p)) this.fs.files.set(p, { dir: true }); } }
  *fsRemove(path) {
    if (!this.fsReady()) return 0;
    path = this.norm(path);
    const f = this.fs.files.get(path);
    if (!f || f.dir) return 0;
    yield { t: 'run', us: A().fsRemoveUs };
    this.fs.files.delete(path);
    return 1;
  }
  fsOpen(path, mode) {
    const none = { kind: 'file', h: null };
    if (!this.fsReady()) return none;
    path = this.norm(path);
    let f = this.fs.files.get(path);
    if (mode.startsWith('r')) { if (!f) return none; }
    else {
      if (f && f.dir) return none;
      this.ensureParents(path);
      if (!f || mode.startsWith('w')) { f = { data: new Uint8Array(0) }; this.fs.files.set(path, f); }
    }
    const h = { id: fileIds++, path, name: path.split('/').pop() || '/', mode, pos: mode.startsWith('a') ? (f.data ? f.data.length : 0) : 0, dir: !!f.dir, closed: false, refs: 1, dirPos: 0 };
    return { kind: 'file', h };
  }
  fileSize(h) { const f = this.fs.files.get(h.path); return f && f.data ? f.data.length : 0; }
  fileAvailable(h) { const f = this.fs.files.get(h.path); return f && f.data ? Math.max(0, f.data.length - h.pos) : 0; }
  fileReadByte(h) { const f = this.fs.files.get(h.path); if (!f || !f.data || h.pos >= f.data.length) return -1; return f.data[h.pos++]; }
  fileRead(h, buf, n) {
    const f = this.fs.files.get(h.path);
    if (!f || !f.data) return 0;
    const k = Math.max(0, Math.min(n, f.data.length - h.pos));
    this.vm.mem.setBytes(buf, f.data.subarray(h.pos, h.pos + k));
    h.pos += k;
    return k;
  }
  *fileWrite(h, bytes) {
    if (h.mode.startsWith('r')) { this.warnOnce('fro', 'writing to a file opened for reading: nothing was written'); return 0; }
    const f = this.fs.files.get(h.path);
    if (!f) return 0;
    const freeBytes = (Math.floor(A().fsBytes / 4096) - this.fsBlocks()) * 4096 + (4096 - ((f.data.length % 4096) || 4096));
    const k = Math.max(0, Math.min(bytes.length, freeBytes));
    if (k < bytes.length) this.warnOnce('fsfull', 'LittleFS is full: write() wrote fewer bytes than asked');
    yield { t: 'run', us: Math.round(k / A().fsWriteBytesPerUs) };
    const nd = new Uint8Array(Math.max(f.data.length, h.pos + k));
    nd.set(f.data);
    nd.set(bytes.subarray(0, k), h.pos);
    f.data = nd;
    h.pos += k;
    return k;
  }
  fileSeek(h, p) { h.pos = Number(p); return 1; }
  fileClose(h) { h.closed = true; }
  fileNext(h) {
    if (!h.dir) return { kind: 'file', h: null };
    const prefix = h.path === '/' ? '/' : h.path + '/';
    const kids = Array.from(this.fs.files.keys()).filter(k => k !== h.path && k.startsWith(prefix) && !k.slice(prefix.length).includes('/')).sort();
    if (h.dirPos >= kids.length) return { kind: 'file', h: null };
    const path = kids[h.dirPos++];
    return this.fsOpen(path, 'r');
  }

  /* ---------------- camera (XIAO ESP32-S3 Sense only) ---------------- */
  *cameraInit(cfgPtr) {
    if (this.model !== 'xiao') { this.out('E (camera) no camera is attached to this board\r\n', 'console'); return ERR.ESP_ERR_NOT_FOUND; }
    const st = this.world.sysType('camera_config_t');
    const rd = name => { const f = st.fields.find(x => x.name === name); return this.vm.mem.read(cfgPtr + f.offset, f.type.size, f.type.canon.signed !== false); };
    const cfg = {};
    for (const f of st.fields) cfg[f.name] = rd(f.name);
    yield { t: 'run', us: A().cameraInitMs * 1000 };
    const want = A().xiaoCamPins;
    const bad = Object.entries(want).filter(([k, v]) => cfg[k] !== v);
    if (bad.length) {
      this.out(`E (camera) Camera probe failed with error 0x105(ESP_ERR_NOT_FOUND)\r\n[sim] wrong camera pin(s): ${bad.map(([k, v]) => `${k}=${cfg[k]} (should be ${v})`).join(', ')}\r\n`, 'console');
      return ERR.ESP_ERR_NOT_FOUND;
    }
    if (cfg.fb_location === 0 && !this.settings.psram) { this.out('E (cam_hal) cam_dma_config(): frame buffer malloc failed — PSRAM is disabled (Tools > PSRAM: OPI PSRAM)\r\n', 'console'); return ERR.ESP_ERR_NO_MEM; }
    if (cfg.pixel_format !== 4) this.warnOnce('camfmt', 'pixel_format is not PIXFORMAT_JPEG: frames are raw and far too big to send over ESP-NOW');
    if (cfg.jpeg_quality < 0 || cfg.jpeg_quality > 63) return ERR.ESP_ERR_INVALID_ARG;
    if (cfg.fb_count < 1) return ERR.ESP_ERR_INVALID_ARG;
    this.camera = { on: true, cfg, out: 0, count: 0, frames: 0 };
    this.log('camera', 'on');
    return ERR.ESP_OK;
  }
  cameraDeinit() { if (this.camera.on) this.log('camera', 'off'); this.camera = { on: false, cfg: null, out: 0, count: 0 }; return ERR.ESP_OK; }
  *cameraGet() {
    const c = this.camera;
    if (!c.on) { this.warnOnce('camoff', 'esp_camera_fb_get() before esp_camera_init() succeeded: returns NULL'); return 0; }
    if (c.out >= c.cfg.fb_count) {
      yield { t: 'delay', us: A().cameraTimeoutMs * 1000 };
      this.out('E (cam_hal) cam_hal: Failed to get the frame on time!\r\n', 'console');
      return 0;
    }
    yield { t: 'delay', us: A().cameraFrameMs * 1000 };
    const img = this.world.cameraImage(this, c.cfg, c.frames++);
    const psram = c.cfg.fb_location === 0;
    const vm = this.vm;
    const st = this.world.sysType('camera_fb_t');
    const fb = vm.malloc(st.size, false);
    const buf = vm.malloc(img.bytes.length, psram);
    if (!fb || !buf) { this.out('E (cam_hal) frame buffer allocation failed\r\n', 'console'); return 0; }
    vm.mem.setBytes(buf, img.bytes);
    const off = n => st.fields.find(f => f.name === n).offset;
    vm.mem.write(fb + off('buf'), 4, buf);
    vm.mem.write(fb + off('len'), 4, img.bytes.length);
    vm.mem.write(fb + off('width'), 4, img.w);
    vm.mem.write(fb + off('height'), 4, img.h);
    vm.mem.write(fb + off('format'), 4, c.cfg.pixel_format);
    c.out++;
    c.count++;
    (this.fbs = this.fbs || new Map()).set(fb, buf);
    return fb;
  }
  cameraReturn(fb) {
    if (!fb) return;
    const buf = this.fbs && this.fbs.get(fb);
    if (buf === undefined) throw new SP.Fault('abort()', 'esp_camera_fb_return() on a pointer that is not a frame buffer (returned twice?)');
    this.vm.free(buf); this.vm.free(fb);
    this.fbs.delete(fb);
    this.camera.out = Math.max(0, this.camera.out - 1);
  }

  /* ---------------- current draw ---------------- */
  currentMa() {
    if (!this.powered) return 0;
    const a = A();
    const k = this.model === 'xiao' ? a.xiao : a.hub;
    if (this.state === 'sleep') return k.sleepMa;
    if (this.state === 'off' || this.state === 'halted' || this.state === 'idle' || this.state === 'crashed') return k.idleMa;
    let ma = k.idleMa;
    if (this.radio.mode) ma = k.wifiMa;
    if (this.camera.on) ma = Math.max(ma, k.cameraMa || ma);
    return ma;
  }
}
SP.Board = Board;
SP.SYSOBJ = SYSOBJ;
})(typeof globalThis !== 'undefined' ? globalThis : this);
