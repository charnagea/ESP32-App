/* Night Shift — circuit model for the workbench: parts, wires, nets, and what happens when
   you power it. A logic-level solver with power rails, grounds, diodes, pull resistors and the
   load switch, plus the damage rules your project learned the hard way. */
(function (G) {
'use strict';
const SP = G.SP;

/* Part library. Pin positions for drawing live in ui/workbench.js. */
const PARTS = {
  xiao: { name: 'XIAO ESP32-S3 Sense', pins: ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', '5V', 'GND', '3V3', 'BAT+', 'BAT-'],
    gpio: { D0: 1, D1: 2, D2: 3, D3: 4, D4: 5, D5: 6, D6: 43, D7: 44, D8: 7, D9: 8, D10: 9 } },
  lilygo: { name: 'LILYGO T-SIM7600E-H', pins: ['VBAT', 'GND', '3V3', '5V', 'IO39', 'IO13', 'IO14', 'IO21', 'IO22', 'IO18', 'IO19', 'IO23', 'IO5', 'IO0'],
    gpio: { IO39: 39, IO13: 13, IO14: 14, IO21: 21, IO22: 22, IO18: 18, IO19: 19, IO23: 23, IO5: 5, IO0: 0 } },
  hcsr501: { name: 'HC-SR501 PIR', pins: ['VCC', 'OUT', 'GND', 'H'] },
  tps22918: { name: 'TPS22918 load switch', pins: ['VIN', 'GND', 'ON', 'CT', 'QOD', 'VOUT'] },
  bat54c: { name: 'BAT54C dual diode', pins: ['A1', 'A2', 'K'] },
  diode: { name: 'Schottky diode', pins: ['A', 'K'] },
  resistor: { name: 'resistor', pins: ['1', '2'] },
  cap: { name: 'capacitor', pins: ['+', '-'] },
  fuse: { name: 'fuse', pins: ['1', '2'] },
  sw: { name: 'switch', pins: ['1', '2'] },
  cell: { name: '18650 cell', pins: ['+', '-'] },
};
SP.PARTS = PARTS;

function fmtOhms(r) { return r >= 1e6 ? (r / 1e6) + ' MΩ' : r >= 1e3 ? (r / 1e3) + ' kΩ' : r + ' Ω'; }
SP.fmtOhms = fmtOhms;

class Circuit {
  constructor(world, def) {
    this.world = world;
    this.parts = new Map();
    for (const p of def.parts || []) this.parts.set(p.id, Object.assign({ props: {} }, p, { props: Object.assign({}, p.props || {}) }));
    this.wires = (def.wires || []).map(w => Object.assign({}, w));
    this.damage = [];
    this.notes = [];
    this.blown = new Set();
    this.rebuild();
  }
  pinId(part, pin) { return part + '.' + pin; }
  addWire(a, b, extra) { this.wires.push(Object.assign({ a, b }, extra || {})); this.rebuild(); }
  removeWire(i) { this.wires.splice(i, 1); this.rebuild(); }
  rebuild() {
    const parent = new Map();
    const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    const add = x => { if (!parent.has(x)) parent.set(x, x); };
    const union = (a, b) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
    for (const [id, p] of this.parts) for (const pin of PARTS[p.type].pins) add(this.pinId(id, pin));
    for (const w of this.wires) union(w.a, w.b);
    for (const [id, p] of this.parts) {
      if (p.type === 'xiao') union(this.pinId(id, 'GND'), this.pinId(id, 'BAT-'));
      if (p.type === 'fuse' && !this.blown.has(id)) union(this.pinId(id, '1'), this.pinId(id, '2'));
      if (p.type === 'sw' && p.props.closed) union(this.pinId(id, '1'), this.pinId(id, '2'));
    }
    this.net = new Map();
    for (const x of parent.keys()) this.net.set(x, find(x));
    this.netPins = new Map();
    for (const [x, n] of this.net) { if (!this.netPins.has(n)) this.netPins.set(n, []); this.netPins.get(n).push(x); }
  }
  netOf(part, pin) { return this.net.get(this.pinId(part, pin)); }
  partsOfType(t) { return Array.from(this.parts.values()).filter(p => p.type === t); }

  /* Solve: who powers what, and the logic level of every net. */
  solve() {
    const W = this.world;
    const S = new Map();
    const st = n => { let s = S.get(n); if (!s) { s = { power: null, gnd: false, drv: [], weak: [], diode: null }; S.set(n, s); } return s; };
    const groundNets = new Set();
    // grounds and supplies of boards and cells
    for (const p of this.parts.values()) {
      if (p.type === 'xiao' || p.type === 'lilygo') {
        const b = W.boards.get(p.board || p.id);
        const g = this.netOf(p.id, 'GND');
        st(g).gnd = true; groundNets.add(g);
        if (p.type === 'xiao' && b && b.usb) st(this.netOf(p.id, '5V')).power = { v: 5.0, gnd: g, src: p.id + ' USB' };
        if (p.type === 'lilygo' && b) {
          if (b.usb) st(this.netOf(p.id, '5V')).power = { v: 5.0, gnd: g, src: p.id + ' USB' };
          const bat = W.battery;
          if (bat && bat.connected && !bat.tripped) st(this.netOf(p.id, 'VBAT')).power = { v: bat.terminalV(), gnd: g, src: 'battery' };
        }
      }
      if (p.type === 'cell') { const g = this.netOf(p.id, '-'); st(g).gnd = true; groundNets.add(g); st(this.netOf(p.id, '+')).power = { v: p.props.v || 3.8, gnd: g, src: p.id }; }
    }
    // iterate: board 3V3 outputs, diodes, load switches feed each other
    const levelOf = n => {
      const s = S.get(n); if (!s) return null;
      if (s.power) return 1;
      if (s.gnd) return 0;
      const strong = s.drv.filter(d => d.level !== null);
      if (strong.length) return strong.some(d => d.level) ? 1 : 0;
      if (s.diode) return 1;
      return null;
    };
    const groundOf = n => { const s = S.get(n); if (!s) return null; if (s.power) return s.power.gnd; if (s.gnd) return n; const d = s.drv.find(x => x.level !== null); if (d) return d.gnd; if (s.diode) return s.diode.gnd; return null; };
    for (let iter = 0; iter < 8; iter++) {
      let changed = false;
      for (const p of this.parts.values()) {
        if (p.type === 'xiao' || p.type === 'lilygo') {
          const b = W.boards.get(p.board || p.id);
          if (!b) continue;
          const on = this.boardSupply(p, S);
          const g = this.netOf(p.id, 'GND');
          if (on) {
            const n3 = this.netOf(p.id, '3V3');
            if (!st(n3).power) { st(n3).power = { v: 3.3, gnd: g, src: p.id + ' 3V3' }; changed = true; }
          }
        }
        if (p.type === 'tps22918') {
          const vin = S.get(this.netOf(p.id, 'VIN'));
          const on = this.netOf(p.id, 'ON');
          const gnd = this.netOf(p.id, 'GND');
          const out = this.netOf(p.id, 'VOUT');
          const onLv = levelOf(on);
          const ok = vin && vin.power && vin.power.gnd === groundOf(gnd) && onLv === 1;
          const s = st(out);
          if (ok && !s.power) { s.power = { v: vin.power.v, gnd: vin.power.gnd, src: p.id }; changed = true; }
          if (ok && s.power && s.power.src === p.id && s.power.v !== vin.power.v) { s.power.v = vin.power.v; changed = true; }
        }
      }
      for (const p of this.parts.values()) {
        if (p.type !== 'resistor' || p.props.ohms > 1000) continue;
        const a = this.netOf(p.id, '1'), b = this.netOf(p.id, '2');
        for (const [x, y] of [[a, b], [b, a]]) {
          const sx = S.get(x), sy = st(y);
          if (sx && sx.power && !sy.power && !sy.gnd) { sy.power = { v: sx.power.v - 0.005, gnd: sx.power.gnd, src: p.id }; changed = true; }
        }
      }
      for (const p of this.parts.values()) {
        const dio = (a, k) => {
          const na = this.netOf(p.id, a), nk = this.netOf(p.id, k);
          if (levelOf(na) === 1 && !st(nk).diode && !st(nk).power) { st(nk).diode = { gnd: groundOf(na), from: p.id }; changed = true; }
        };
        if (p.type === 'diode') dio(p.props.reversed ? 'K' : 'A', p.props.reversed ? 'A' : 'K');
        if (p.type === 'bat54c') { dio('A1', 'K'); dio('A2', 'K'); }
      }
      // logic drivers: board GPIOs and PIR outputs
      for (const s of S.values()) s.drv = [];
      for (const p of this.parts.values()) {
        if (p.type === 'xiao' || p.type === 'lilygo') {
          const b = W.boards.get(p.board || p.id);
          if (!b) continue;
          const g = this.netOf(p.id, 'GND');
          for (const [pin, gpio] of Object.entries(PARTS[p.type].gpio)) {
            const d = b.pinDrive(gpio);
            const n = this.netOf(p.id, pin);
            if (d !== null) st(n).drv.push({ level: d, gnd: g, src: p.id + '.' + pin });
          }
        }
        if (p.type === 'hcsr501') {
          const pir = W.pirs.get(p.id);
          if (pir && pir.powered) st(this.netOf(p.id, 'OUT')).drv.push({ level: pir.out ? 1 : 0, gnd: pir.gndNet, src: p.id + '.OUT' });
        }
      }
      if (!changed) break;
    }
    // weak levels through resistors (pull-ups, pull-downs, series resistors)
    const weakOf = n => { const l = levelOf(n); if (l !== null) return { level: l, gnd: groundOf(n) }; const s = S.get(n); return s && s.weak.length ? { level: s.weak[0].level, gnd: s.weak[0].gnd } : null; };
    for (let iter = 0; iter < 10; iter++) {
      let changed = false;
      for (const p of this.parts.values()) {
        if (p.type !== 'resistor') continue;
        const a = this.netOf(p.id, '1'), b = this.netOf(p.id, '2');
        for (const [x, y] of [[a, b], [b, a]]) {
          const wx = weakOf(x);
          const sy = st(y);
          if (wx && levelOf(y) === null && !sy.weak.length) { sy.weak.push({ level: wx.level, via: p.id, ohms: p.props.ohms, gnd: wx.gnd }); changed = true; }
        }
      }
      if (!changed) break;
    }
    this.S = S;
    this.levelOf = levelOf;
    this.groundOf = groundOf;
    return S;
  }
  boardSupply(p, S) {
    const W = this.world;
    const b = W.boards.get(p.board || p.id);
    if (!b) return false;
    if (b.usb || b.externalPower) return true;
    if (p.type === 'xiao') {
      const s = S.get(this.netOf(p.id, 'BAT+'));
      const g = this.netOf(p.id, 'BAT-');
      if (s && s.power && s.power.v >= SP.ASSUME.xiaoMinV && s.power.gnd === g) return true;
      if (s && s.power && s.power.gnd === this.netOf(p.id, 'GND') && g === this.netOf(p.id, 'GND')) return s.power.v >= SP.ASSUME.xiaoMinV;
      return false;
    }
    if (p.type === 'lilygo') { const bat = W.battery; return !!(bat && bat.connected && !bat.tripped && W.hubSwitchOn); }
    return false;
  }
  /* Level seen by a board pin: 1, 0, or null (floating). */
  readLevel(part, pin, boardGnd) {
    const n = this.netOf(part, pin);
    const s = this.S && this.S.get(n);
    if (!s) return null;
    if (s.power) return s.power.gnd === boardGnd ? 1 : null;
    if (s.gnd) return n === boardGnd ? 0 : null;
    const strong = s.drv.filter(d => d.level !== null);
    if (strong.length) { const g = strong[0].gnd; if (g !== boardGnd) return null; return strong.some(d => d.level) ? 1 : 0; }
    if (s.diode) return s.diode.gnd === boardGnd ? 1 : null;
    if (s.weak.length) { const w = s.weak[0]; return w.gnd === boardGnd ? w.level : null; }
    return null;
  }
  powerAt(part, pin) { const s = this.S && this.S.get(this.netOf(part, pin)); return s && s.power ? s.power : null; }
  connected(a, b) { return this.net.get(a) === this.net.get(b); }

  /* Static checks before power-on: return a list of {severity, msg, parts}. */
  check() {
    const out = [];
    const S = this.solve();
    for (const [n, s] of S) {
      if (s.power && s.gnd) out.push({ severity: 'damage', msg: `Short circuit: ${s.power.src} is wired straight to ground (${this.describeNet(n)}).`, net: n });
      if (s.power && s.drv.some(d => d.level === 0)) out.push({ severity: 'damage', msg: `A GPIO driven LOW is wired to a supply (${this.describeNet(n)}): the pin fights the supply and can be destroyed.`, net: n });
      if (s.gnd && s.drv.some(d => d.level === 1)) out.push({ severity: 'warn', msg: `A GPIO driven HIGH is wired straight to ground (${this.describeNet(n)}): it is shorted and can be damaged.`, net: n });
      const hi = s.drv.filter(d => d.level === 1), lo = s.drv.filter(d => d.level === 0);
      if (hi.length && lo.length) out.push({ severity: 'warn', msg: `Two outputs fight on one wire (${hi[0].src} HIGH vs ${lo[0].src} LOW).`, net: n });
      if (s.power && s.power.v > 3.6 && this.netPins.get(n).some(x => this.isGpio(x))) out.push({ severity: 'damage', msg: `${s.power.v.toFixed(1)} V reaches a GPIO (${this.describeNet(n)}). ESP32 pins are 3.3 V parts [DS, unverified]: this can destroy the pin.`, net: n });
    }
    for (const p of this.parts.values()) {
      if (p.type === 'hcsr501') {
        const vcc = S.get(this.netOf(p.id, 'VCC')), gnd = this.netOf(p.id, 'GND');
        const gs = S.get(gnd);
        if (vcc && vcc.gnd && gs && gs.power) out.push({ severity: 'warn', msg: `${p.label || p.id}: supply reversed (VCC on ground, GND on the supply). This HC-SR501 has a reverse-polarity diode [DS, unverified], so it just won't work. The AM312 you lost in April had none (M-14): check polarity with the multimeter before power.`, part: p.id });
        const h = S.get(this.netOf(p.id, 'H'));
        if (h && (h.power || h.drv.some(d => d.level === 1))) out.push({ severity: 'warn', msg: `${p.label || p.id}: something feeds the H pad. On your bench this held OUT HIGH all the time (M-04); never feed the H pad (lesson 7).`, part: p.id });
      }
      if (p.type === 'tps22918') {
        const on = this.netOf(p.id, 'ON');
        if (this.levelOf(on) === null && !(S.get(on) && S.get(on).weak.length)) out.push({ severity: 'warn', msg: `${p.label || p.id}: the ON pin floats when nothing drives it. TI: "Do not leave floating" [DS, TPS]. Add the 470 kΩ pull-down to GND.`, part: p.id });
        const qod = this.netOf(p.id, 'QOD'), vout = this.netOf(p.id, 'VOUT');
        if (qod !== vout) out.push({ severity: 'info', msg: `${p.label || p.id}: QOD is not tied to VOUT, so VOUT floats instead of discharging when the switch turns off [DS, TPS §8.3.2].`, part: p.id });
      }
      if (p.type === 'xiao') {
        const b = this.world.boards.get(p.board || p.id);
        const bat = S.get(this.netOf(p.id, 'BAT+'));
        if (b && b.usb && bat && bat.power && bat.power.src !== p.id + ' USB') out.push({ severity: 'warn', msg: `${p.label || p.id}: USB is plugged in while BAT+ is on the riser. The load switch does not block reverse current [DS, TPS]: USB can back-feed the battery line (S-07). Unplug the riser before using USB.`, part: p.id });
        const bm = S.get(this.netOf(p.id, 'BAT-')), bp = this.netOf(p.id, 'BAT+');
        if (bm && bm.power && S.get(bp) && S.get(bp).gnd) out.push({ severity: 'damage', msg: `${p.label || p.id}: battery pads reversed (BAT+ on ground, BAT- on the supply). The charger on the board is not protected against this [E].`, part: p.id });
      }
      if (p.type === 'resistor') {
        const a = this.netOf(p.id, '1'), b = this.netOf(p.id, '2');
        const la = this.levelOf(a), lb = this.levelOf(b);
        if (la !== null && lb !== null && la !== lb) {
          const ma = 3.3 / p.props.ohms * 1000;
          if (ma > 1) out.push({ severity: ma > 20 ? 'damage' : 'warn', msg: `${p.label || p.id} (${fmtOhms(p.props.ohms)}) sits between a HIGH and a LOW net and draws ${ma.toFixed(ma < 10 ? 1 : 0)} mA all the time.`, part: p.id });
        }
      }
      if (p.type === 'cap' && p.props.polarized) {
        const plus = S.get(this.netOf(p.id, '+')), minus = S.get(this.netOf(p.id, '-'));
        if (plus && plus.gnd && minus && minus.power) out.push({ severity: 'damage', msg: `${p.label || p.id}: electrolytic capacitor in backwards (the stripe marks −). Reversed, it can vent [E].`, part: p.id });
      }
    }
    return out;
  }
  isGpio(pinId) {
    const [part, pin] = pinId.split('.');
    const p = this.parts.get(part);
    return !!(p && PARTS[p.type].gpio && PARTS[p.type].gpio[pin] !== undefined);
  }
  describeNet(n) {
    const pins = this.netPins.get(n) || [];
    return pins.slice(0, 4).map(x => { const [part, pin] = x.split('.'); const p = this.parts.get(part); return (p && p.label ? p.label : part) + ' ' + pin; }).join(', ') + (pins.length > 4 ? '…' : '');
  }
  /* What a multimeter would read between two points. mode: 'V' | 'ohm' */
  meter(a, b, mode, poweredOn) {
    if (mode === 'ohm') {
      if (poweredOn) return { text: 'Turn the power off before measuring resistance', bad: true };
      if (this.net.get(a) === this.net.get(b)) return { text: '0.0 Ω — connected', beep: true };
      const r = this.seriesR(a, b);
      if (r !== null) return { text: fmtOhms(r) };
      return { text: 'OL (open — not connected)' };
    }
    if (!poweredOn) return { text: '0.00 V (nothing is powered)' };
    const va = this.voltAt(a), vb = this.voltAt(b);
    if (va === null || vb === null) return { text: '— (one probe is on a floating wire: the reading drifts)' };
    return { text: (va - vb).toFixed(2) + ' V' };
  }
  voltAt(pinId) {
    const n = this.net.get(pinId);
    const s = this.S && this.S.get(n);
    if (!s) return null;
    if (s.power) return s.power.v;
    if (s.gnd) return 0;
    const d = s.drv.find(x => x.level !== null);
    if (d) return d.level ? 3.3 : 0;
    if (s.diode) return 3.0;
    if (s.weak.length) return s.weak[0].level ? 3.3 : 0;
    return null;
  }
  seriesR(a, b) {
    const na = this.net.get(a), nb = this.net.get(b);
    for (const p of this.parts.values()) {
      if (p.type !== 'resistor') continue;
      const x = this.netOf(p.id, '1'), y = this.netOf(p.id, '2');
      if ((x === na && y === nb) || (x === nb && y === na)) return p.props.ohms;
    }
    return null;
  }
}
SP.Circuit = Circuit;
})(typeof globalThis !== 'undefined' ? globalThis : this);
