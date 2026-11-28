/* Night Shift — the workbench: parts, wires you run by clicking pins, a multimeter, PIR pots. */
(function (G) {
'use strict';
const SP = G.SP, UI = SP.UI, esc = UI.esc;

class Bench {
  constructor(root, app) {
    this.root = root; this.app = app;
    this.mode = 'wire'; this.pending = null; this.selWire = -1; this.probes = [];
    root.innerHTML = `<div class="benchbar">
        <div class="seg" role="group" aria-label="Bench tool">
          <button data-mode="wire" class="on" title="Click a pin, then another pin">Wire</button>
          <button data-mode="V" title="Multimeter, DC volts: red probe, then black probe">Meter V</button>
          <button data-mode="ohm" title="Multimeter, continuity: power off">Meter Ω</button>
        </div>
        <button class="ghost" data-act="undo">Undo wire</button>
        <button class="ghost" data-act="clear">Remove my wires</button>
        <span class="benchmsg" aria-live="polite"></span>
      </div>
      <div class="benchwrap"><svg class="bench" viewBox="0 0 980 620" role="img" aria-label="Workbench"></svg>
        <div class="meter" hidden><div class="meterface"><span class="mread">—</span><span class="mmode">V DC</span></div><div class="mprobes"></div></div>
        <div class="pots" hidden></div>
      </div>`;
    this.svg = root.querySelector('svg.bench');
    this.msg = root.querySelector('.benchmsg');
    this.meterEl = root.querySelector('.meter');
    this.potsEl = root.querySelector('.pots');
    root.querySelector('.seg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; this.setMode(b.dataset.mode); });
    root.querySelector('[data-act=undo]').onclick = () => { const w = this.player.wires; if (w.length) { w.pop(); this.changed(); } };
    root.querySelector('[data-act=clear]').onclick = () => { if (!this.player.wires.length) return; this.player.wires.length = 0; this.changed(); };
    this.svg.addEventListener('click', e => this.onClick(e));
    this.svg.addEventListener('mousemove', e => this.onMove(e));
    this.svg.addEventListener('mouseleave', () => { this.ghost = null; this.drawGhost(); });
    document.addEventListener('keydown', e => {
      if (!this.root.offsetParent) return;
      if (e.key === 'Escape') { this.pending = null; this.selWire = -1; this.probes = []; this.render(); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.selWire >= 0 && !/INPUT|TEXTAREA/.test(document.activeElement.tagName) && !document.activeElement.closest('.CodeMirror')) { this.player.wires.splice(this.selWire, 1); this.selWire = -1; this.changed(); e.preventDefault(); }
    });
  }
  setMode(m) {
    this.mode = m; this.pending = null; this.probes = [];
    this.root.querySelectorAll('.seg button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    this.meterEl.hidden = m === 'wire';
    this.root.querySelector('.mmode').textContent = m === 'V' ? 'V DC' : 'Ω / continuity';
    this.root.querySelector('.mread').textContent = '—';
    this.say(m === 'wire' ? (this.level.bench.hint || 'Click a pin, then another pin, to run a wire. Click a wire, then Delete, to remove it.') : 'Click the red probe\'s pin, then the black probe\'s pin.');
    this.render();
  }
  say(t) { this.msg.textContent = t || ''; }
  load(level, player) {
    this.level = level; this.player = player;
    this.parts = level.bench.parts.map(p => Object.assign({}, p));
    this.byId = new Map(this.parts.map(p => [p.id, p]));
    this.locked = (level.bench.wires || []).map(w => ({ a: w.a, b: w.b }));
    this.root.querySelector('.seg [data-mode=wire]').hidden = !!level.bench.meterOnly;
    this.root.querySelector('[data-act=undo]').hidden = !!level.bench.meterOnly;
    this.root.querySelector('[data-act=clear]').hidden = !!level.bench.meterOnly;
    this.setMode(level.bench.meterOnly ? 'V' : 'wire');
    this.renderPots();
    this.render();
  }
  changed() { this.render(); this.app.onBenchChanged(); }
  allWires() { return this.locked.map(w => Object.assign({ locked: true }, w)).concat(this.player.wires.map((w, i) => Object.assign({ idx: i }, w))); }
  path(a, b) {
    const pa = this.pinPos(a), pb = this.pinPos(b);
    const off = s => s === 'l' ? [-60, 0] : s === 'r' ? [60, 0] : [0, 60];
    const [ax, ay] = off(pa.side), [bx, by] = off(pb.side);
    return `M${pa.x} ${pa.y} C${pa.x + ax} ${pa.y + ay} ${pb.x + bx} ${pb.y + by} ${pb.x} ${pb.y}`;
  }
  pinPos(id) { const [pid, pin] = id.split('.'); return UI.pinXY(this.byId.get(pid), pin); }
  render() {
    const wires = this.allWires();
    const ext = this.parts.reduce((m, p) => { const g = UI.PARTGEOM[p.type]; return [Math.max(m[0], p.x + g.w + 70), Math.max(m[1], p.y + g.h + 50)]; }, [640, 420]);
    this.svg.setAttribute('viewBox', `0 0 ${ext[0]} ${ext[1]}`);
    let s = `<defs><pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" class="griddot"/></pattern></defs><rect width="${ext[0]}" height="${ext[1]}" fill="url(#grid)" class="benchbg"/>`;
    s += '<g class="wires">' + wires.map((w, i) => `<path d="${this.path(w.a, w.b)}" class="wire ${UI.wireClass(w.a, w.b)}${w.locked ? ' locked' : ''}${!w.locked && w.idx === this.selWire ? ' sel' : ''}" ${w.locked ? '' : `data-wire="${w.idx}"`}/>`).join('') + '</g>';
    s += this.parts.map(UI.partSVG).join('');
    s += '<g class="probes">' + this.probes.map((p, i) => { const q = this.pinPos(p); return `<circle cx="${q.x}" cy="${q.y}" r="10" class="probe ${i ? 'black' : 'red'}"/>`; }).join('') + '</g>';
    s += '<path class="ghost"/>';
    this.svg.innerHTML = s;
    if (this.pending) { const el = this.svg.querySelector(`.pin[data-pin="${CSS.escape(this.pending)}"]`); if (el) el.classList.add('pending'); }
    this.applyLive();
  }
  drawGhost() {
    const g = this.svg.querySelector('path.ghost'); if (!g) return;
    if (!this.pending || !this.ghost) { g.setAttribute('d', ''); return; }
    const p = this.pinPos(this.pending);
    g.setAttribute('d', `M${p.x} ${p.y} L${this.ghost.x} ${this.ghost.y}`);
  }
  svgPoint(e) { const pt = this.svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; return pt.matrixTransform(this.svg.getScreenCTM().inverse()); }
  onMove(e) { if (this.pending) { this.ghost = this.svgPoint(e); this.drawGhost(); } }
  onClick(e) {
    const pinEl = e.target.closest('.pin');
    const wireEl = e.target.closest('[data-wire]');
    if (this.mode !== 'wire') { if (pinEl) this.probe(pinEl.dataset.pin); return; }
    if (pinEl) {
      const id = pinEl.dataset.pin;
      if (!this.pending) { this.pending = id; this.selWire = -1; this.say(`From ${this.nice(id)} — now click where it goes. Esc cancels.`); this.render(); return; }
      if (this.pending === id) { this.pending = null; this.render(); return; }
      const a = this.pending, b = id;
      this.pending = null;
      const dup = this.allWires().some(w => (w.a === a && w.b === b) || (w.a === b && w.b === a));
      if (dup) { this.say('Those two pins are already joined.'); this.render(); return; }
      this.player.wires.push({ a, b });
      this.say(`Wired ${this.nice(a)} → ${this.nice(b)}.`);
      this.changed();
      return;
    }
    if (wireEl) { this.selWire = +wireEl.dataset.wire; const w = this.player.wires[this.selWire]; this.say(`Selected ${this.nice(w.a)} → ${this.nice(w.b)}. Press Delete to remove it.`); this.render(); return; }
    if (this.pending || this.selWire >= 0) { this.pending = null; this.selWire = -1; this.render(); }
  }
  nice(id) { const [pid, pin] = id.split('.'); const p = this.byId.get(pid); return `${p.label || pid} ${pin}`; }
  probe(id) {
    if (this.probes.length >= 2) this.probes = [];
    this.probes.push(id);
    this.render();
    const box = this.root.querySelector('.mprobes');
    box.innerHTML = this.probes.map((p, i) => `<span class="${i ? 'blk' : 'red'}">${i ? 'black' : 'red'}: ${esc(this.nice(p))}</span>`).join('');
    if (this.probes.length === 2) {
      const r = this.app.meterRead(this.probes[0], this.probes[1], this.mode);
      this.root.querySelector('.mread').textContent = r.text;
      this.meterEl.classList.toggle('beep', !!r.beep);
      this.say(r.bad ? r.text : 'Reading shown on the meter.');
    }
  }
  renderPots() {
    const adj = (this.level.bench.adjustable || []).filter(id => this.byId.get(id) && this.byId.get(id).type === 'hcsr501');
    this.potsEl.hidden = !adj.length;
    if (!adj.length) { this.potsEl.innerHTML = ''; return; }
    const id = adj[0];
    const base = (this.level.scene.pirs || []).find(p => p.id === id) || {};
    const cur = Object.assign({ sens: base.sens, delayS: base.delayS, mode: base.mode }, this.player.props[id] || {});
    const reach = s => (SP.ASSUME.pir.minRangeM + (SP.ASSUME.pir.maxRangeM - SP.ASSUME.pir.minRangeM) * s).toFixed(1);
    this.potsEl.innerHTML = `<h4>HC-SR501 settings</h4>
      <label>Sensitivity pot <input type="range" min="0" max="1" step="0.05" value="${cur.sens}" data-k="sens"><output>${Math.round(cur.sens * 100)} % · reach ≈ ${reach(cur.sens)} m [E]</output></label>
      <label>Time-delay pot <input type="range" min="5" max="120" step="1" value="${cur.delayS}" data-k="delayS"><output>${cur.delayS} s</output></label>
      <div class="jumper">Jumper <button data-j="L" class="${cur.mode === 'L' ? 'on' : ''}">L single</button><button data-j="H" class="${cur.mode === 'H' ? 'on' : ''}">H repeat</button></div>
      <p class="fine">Reach is the game's model: 3–7 m [DS] mapped onto the pot [E].</p>`;
    const set = (k, v) => { this.player.props[id] = Object.assign({}, this.player.props[id] || {}, { [k]: v }); this.app.onBenchChanged(); };
    this.potsEl.querySelectorAll('input[type=range]').forEach(inp => inp.oninput = () => {
      const v = +inp.value; set(inp.dataset.k, v);
      inp.nextElementSibling.textContent = inp.dataset.k === 'sens' ? `${Math.round(v * 100)} % · reach ≈ ${reach(v)} m [E]` : `${v} s`;
    });
    this.potsEl.querySelectorAll('[data-j]').forEach(b => b.onclick = () => { set('mode', b.dataset.j); this.potsEl.querySelectorAll('[data-j]').forEach(x => x.classList.toggle('on', x === b)); });
  }
  /* live state from a running world */
  setLive(world) { this.world = world; this.applyLive(); }
  applyLive() {
    const w = this.world;
    this.svg.querySelectorAll('.part').forEach(el => el.classList.remove('powered', 'asleep'));
    if (!w) return;
    for (const p of this.parts) {
      const el = this.svg.querySelector(`.part[data-part="${CSS.escape(p.id)}"]`); if (!el) continue;
      if (p.board) {
        const b = w.boards.get(p.board); if (!b) continue;
        el.classList.toggle('powered', b.powered && b.state !== 'sleep');
        el.classList.toggle('asleep', b.powered && b.state === 'sleep');
        const led = el.querySelector('[data-led]');
        if (led) led.classList.toggle('lit', b.powered && b.pinDrive(21) === 0);
      }
      if (p.type === 'hcsr501') { const pir = w.pirs.get(p.id); const o = el.querySelector('.outled'); if (o) o.classList.toggle('lit', !!(pir && pir.powered && pir.out)); el.classList.toggle('powered', !!(pir && pir.powered)); }
    }
  }
}
UI.Bench = Bench;
})(typeof globalThis !== 'undefined' ? globalThis : this);
