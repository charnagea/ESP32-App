/* Night Shift — the soldering bench: find the pad, heat the joint, feed solder, solder away
   first, iron away last. Timings are the game's [E] rules of thumb, not a datasheet. */
(function (G) {
'use strict';
const SP = G.SP, UI = SP.UI, esc = UI.esc;
const XIAO_FRONT = { w: 220, h: 290, pads: (() => { const o = {}; ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6'].forEach((n, i) => o[n] = [22, 66 + i * 30]); ['5V', 'GND', '3V3', 'D10', 'D9', 'D8', 'D7'].forEach((n, i) => o[n] = [198, 66 + i * 30]); return o; })() };
const XIAO_BACK = { w: 220, h: 290, pads: { 'BAT-': [110, 92], 'BAT+': [110, 138] } };   // BAT− nearer the USB end [DS, Seeed]; exact spacing [E]
const PIR = { w: 220, h: 200, pads: { VCC: [70, 160], OUT: [110, 160], GND: [150, 160], H: [196, 70] } };
const RULE = { hotS: 1.2, maxS: 6, feedMin: 0.35, feedMax: 1.6 };   // [E]

class Solder {
  constructor(root, app) {
    this.root = root; this.app = app;
    root.innerHTML = `<div class="solderwrap">
      <div class="sboard"><canvas width="300" height="330" aria-label="Board: click the pad for this joint"></canvas><p class="fine side"></p></div>
      <div class="sjoint">
        <div class="jhead"><span class="jn"></span><h3 class="jt"></h3><p class="jw"></p></div>
        <canvas class="close" width="460" height="230" aria-label="Close-up of the joint. Hold the mouse button to heat; hold F to feed solder."></canvas>
        <div class="bars"><label>Heat <meter class="heat" min="0" max="7" low="1.2" high="6" optimum="3"></meter></label><label>Solder <meter class="feed" min="0" max="2" low="0.35" high="1.6" optimum="0.8"></meter></label></div>
        <p class="sstep" aria-live="polite"></p>
        <div class="sbtns"><button class="feedbtn" title="Hold to feed solder (or hold F)">Hold to feed solder (F)</button><button class="ghost redo">Redo this joint</button><button class="next">Next joint</button></div>
      </div>
      <ol class="jlist"></ol></div>`;
    this.bcv = root.querySelector('.sboard canvas'); this.ccv = root.querySelector('canvas.close');
    this.bcv.addEventListener('click', e => this.pickPad(e));
    this.ccv.addEventListener('pointerdown', e => { if (this.step === 'heat') { this.ironOn(); this.ccv.setPointerCapture(e.pointerId); } });
    this.ccv.addEventListener('pointerup', () => this.ironOff());
    const fb = root.querySelector('.feedbtn');
    fb.addEventListener('pointerdown', () => this.feedOn()); fb.addEventListener('pointerup', () => this.feedOff()); fb.addEventListener('pointerleave', () => this.feedOff());
    document.addEventListener('keydown', e => { if (!this.root.offsetParent) return; if (e.key === 'f' || e.key === 'F') { if (!e.repeat) this.feedOn(); } if (e.key === ' ' && this.step === 'heat' && !e.repeat) { e.preventDefault(); this.ironOn(); } });
    document.addEventListener('keyup', e => { if (!this.root.offsetParent) return; if (e.key === 'f' || e.key === 'F') this.feedOff(); if (e.key === ' ') this.ironOff(); });
    root.querySelector('.redo').onclick = () => this.startJoint(this.i);
    root.querySelector('.next').onclick = () => { const j = this.joints; const n = j.findIndex((x, k) => k > this.i && !this.isGood(x.id)); this.startJoint(n >= 0 ? n : (this.i + 1) % j.length); };
  }
  load(level, player) {
    this.level = level; this.player = player; this.joints = level.solder.joints;
    player.props.solder = player.props.solder || {};
    const first = this.joints.findIndex(j => !this.isGood(j.id));
    this.startJoint(first >= 0 ? first : 0);
  }
  isGood(id) { const s = this.player.props.solder[id]; return s && s.grade === 'good'; }
  startJoint(i) {
    this.i = i; const j = this.joints[i];
    this.step = 'pad'; this.t0 = this.tFeed0 = null; this.heat = 0; this.fed = 0; this.feeding = false; this.iron = false; this.result = null;
    this.root.querySelector('.jn').textContent = `Joint ${i + 1} of ${this.joints.length}`;
    this.root.querySelector('.jt').textContent = `${j.wire} ${j.awg} AWG → ${j.board === 'xiao' ? 'XIAO' : 'HC-SR501'} ${j.pad}`;
    this.root.querySelector('.jw').textContent = `${j.why}. The other end goes to ${j.to}.`;
    this.root.querySelector('.side').textContent = j.board === 'xiao' ? (j.side === 'back' ? 'XIAO, underside (battery pads). [DS, Seeed]: BAT− is the pad nearer the USB socket.' : 'XIAO, top side. Pad order as drawn is [unverified]: read your board\'s silkscreen.') : 'HC-SR501, under the lens cap. Pin order as drawn is [unverified]: read the labels.';
    this.say(`Find ${j.pad} on the board and click it.`);
    this.renderList(); this.drawBoard(); this.drawClose();
  }
  say(t) { this.root.querySelector('.sstep').textContent = t; }
  geo() { const j = this.joints[this.i]; return j.board === 'pir' ? PIR : j.side === 'back' ? XIAO_BACK : XIAO_FRONT; }
  pickPad(e) {
    if (this.step !== 'pad') return;
    const r = this.bcv.getBoundingClientRect(), x = (e.clientX - r.left) * this.bcv.width / r.width - 40, y = (e.clientY - r.top) * this.bcv.height / r.height - 20;
    const g = this.geo(); let hit = null;
    for (const [n, [px, py]] of Object.entries(g.pads)) if (Math.hypot(px - x, py - y) < 13) hit = n;
    if (!hit) return;
    const j = this.joints[this.i];
    if (hit !== j.pad) { this.say(`That is ${hit}, not ${j.pad}. On the real board, read the silkscreen next to the pad.`); return; }
    this.step = 'heat'; this.say('Hold the mouse button on the close-up (or hold Space) to heat pad and wire together. When the heat bar is in the green, hold F to feed solder; let go of F, then of the iron.');
    this.drawBoard(); this.tick();
  }
  ironOn() { if (this.step !== 'heat' || this.iron) return; this.iron = true; this.t0 = performance.now(); this.tick(); }
  feedOn() { if (!this.iron || this.feeding) return; this.feeding = true; this.tFeed0 = this.tFeed0 || performance.now(); this.feedStart = performance.now(); }
  feedOff() { if (!this.feeding) return; this.feeding = false; this.fed += (performance.now() - this.feedStart) / 1000; }
  ironOff() {
    if (!this.iron) return;
    this.iron = false;
    const now = performance.now(), heatS = (now - this.t0) / 1000;
    const stillFeeding = this.feeding; if (stillFeeding) this.feedOff();
    const preheat = this.tFeed0 ? (this.tFeed0 - this.t0) / 1000 : null;
    let grade, why;
    if (preheat === null) { grade = 'none'; why = 'No solder was fed: the wire is only resting on the pad.'; }
    else if (heatS > RULE.maxS) { grade = 'lifted'; why = `Iron on for ${heatS.toFixed(1)} s: the pad overheated and started to lift. Get in and out in a few seconds.`; }
    else if (preheat < RULE.hotS) { grade = 'cold'; why = `Solder fed after ${preheat.toFixed(1)} s: the joint was not hot yet. It sits as a dull ball — a cold joint.`; }
    else if (stillFeeding) { grade = 'cold'; why = 'The iron left while solder was still feeding: the joint froze as it moved. Solder away first, then the iron.'; }
    else if (this.fed < RULE.feedMin) { grade = 'thin'; why = 'Too little solder: it does not wrap the wire.'; }
    else if (this.fed > RULE.feedMax) { grade = 'bridge'; why = 'Too much solder: it ran over to the neighbouring pad — a bridge. Wick it off and redo.'; }
    else { grade = 'good'; why = 'Shiny, a low cone around the wire. Good joint. On the real bench: continuity to the pad, and none to its neighbours.'; }
    this.heat = heatS; this.result = grade; this.step = 'done';
    this.player.props.solder[this.joints[this.i].id] = { grade };
    this.say(why); this.drawClose(); this.renderList(); this.app.onSolderChanged();
  }
  tick() {
    if (this.step === 'heat' || this.iron) {
      if (this.iron) this.heat = (performance.now() - this.t0) / 1000;
      const fedNow = this.fed + (this.feeding ? (performance.now() - this.feedStart) / 1000 : 0);
      this.root.querySelector('.heat').value = Math.min(7, this.heat); this.root.querySelector('.feed').value = Math.min(2, fedNow);
      this.drawClose(fedNow);
      if (this.iron) requestAnimationFrame(() => this.tick());
    }
  }
  renderList() {
    const ol = this.root.querySelector('.jlist');
    ol.innerHTML = this.joints.map((j, k) => { const s = this.player.props.solder[j.id]; const g = s ? s.grade : ''; return `<li class="${k === this.i ? 'cur ' : ''}${g}"><button data-k="${k}">${esc((j.board === 'xiao' ? 'XIAO ' : 'PIR ') + j.pad)}</button><span>${g ? esc(g) : '—'}</span></li>`; }).join('');
    ol.querySelectorAll('button').forEach(b => b.onclick = () => this.startJoint(+b.dataset.k));
  }
  drawBoard() {
    const c = this.bcv, g = c.getContext('2d'), geo = this.geo(), j = this.joints[this.i];
    g.clearRect(0, 0, c.width, c.height); g.save(); g.translate(40, 20);
    g.fillStyle = j.board === 'pir' ? '#1d5a36' : '#1d3f7a'; g.strokeStyle = '#0a1020';
    g.beginPath(); g.roundRect(0, 0, geo.w, geo.h, 12); g.fill(); g.stroke();
    if (j.board === 'xiao' && j.side !== 'back') { g.fillStyle = '#9aa3ad'; g.fillRect(geo.w / 2 - 30, -14, 60, 26); g.fillStyle = '#c9ccd2'; g.font = '11px system-ui'; g.fillText('USB-C', geo.w / 2 - 16, 4); g.fillStyle = '#20252c'; g.fillRect(60, 120, 100, 90); }
    if (j.board === 'xiao' && j.side === 'back') { g.fillStyle = '#9aa3ad'; g.fillRect(geo.w / 2 - 30, -14, 60, 26); g.fillStyle = '#c9ccd2'; g.font = '11px system-ui'; g.fillText('USB end (socket on the other side)', geo.w / 2 - 95, 30); }
    if (j.board === 'pir') { g.fillStyle = '#e9ecef'; g.beginPath(); g.arc(110, 75, 50, 0, 7); g.fill(); }
    g.font = '12px "IBM Plex Mono", monospace';
    for (const [n, [x, y]] of Object.entries(geo.pads)) {
      const done = this.joints.some(q => q.pad === n && q.board === j.board && this.isGood(q.id));
      g.fillStyle = done ? '#d8dde3' : '#c9a227'; g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill();
      g.fillStyle = '#0b0f14'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill();
      g.fillStyle = '#e8eef2'; const lx = x < 60 ? x + 13 : x > 160 ? x - 13 - g.measureText(n).width : x - g.measureText(n).width / 2; g.fillText(n, lx, x < 60 || x > 160 ? y + 4 : y + 24);
      if (this.step !== 'pad' && n === j.pad) { g.strokeStyle = '#ffb067'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 13, 0, 7); g.stroke(); g.lineWidth = 1; }
    }
    g.restore();
  }
  drawClose(fedNow) {
    const c = this.ccv, g = c.getContext('2d'), W = c.width, H = c.height, j = this.joints[this.i];
    g.clearRect(0, 0, W, H); g.fillStyle = '#0d1612'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1d3f7a'; g.fillRect(0, H * 0.62, W, H * 0.38);
    g.fillStyle = '#c9a227'; g.fillRect(W / 2 - 36, H * 0.6, 72, 10);
    const col = { red: '#d33', black: '#222', yellow: '#e5c600', blue: '#2f6fe0', green: '#2aa152' }[j.wire] || '#ccc';
    g.strokeStyle = col; g.lineWidth = 12; g.beginPath(); g.moveTo(W, H * 0.3); g.lineTo(W / 2 + 40, H * 0.52); g.stroke();
    g.strokeStyle = '#d7b27a'; g.lineWidth = 5; g.beginPath(); g.moveTo(W / 2 + 40, H * 0.52); g.lineTo(W / 2 - 18, H * 0.6); g.stroke();
    const f = fedNow !== undefined ? fedNow : this.fed;
    const r = this.result;
    if (f > 0 || r) {
      g.fillStyle = r === 'cold' ? '#8c8f93' : r === 'lifted' ? '#b48a6a' : '#e6e9ee';
      g.beginPath();
      if (r === 'cold') g.arc(W / 2 - 4, H * 0.55, 14 + f * 6, 0, 7);
      else if (r === 'bridge') g.ellipse(W / 2 + 10, H * 0.6, 70, 14, 0, Math.PI, 0);
      else { const w = 18 + Math.min(f, 1.6) * 20; g.moveTo(W / 2 - w, H * 0.6); g.quadraticCurveTo(W / 2 - 6, H * 0.6 - 10 - f * 14, W / 2 + w, H * 0.6); }
      g.fill();
      if (r === 'good') { g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2; g.beginPath(); g.moveTo(W / 2 - 14, H * 0.56); g.lineTo(W / 2 - 4, H * 0.52); g.stroke(); }
    }
    if (this.iron) { g.strokeStyle = '#9aa3ad'; g.lineWidth = 10; g.beginPath(); g.moveTo(40, 20); g.lineTo(W / 2 - 30, H * 0.56); g.stroke(); g.fillStyle = `rgba(255,${Math.max(80, 200 - this.heat * 30)},60,.85)`; g.beginPath(); g.arc(W / 2 - 30, H * 0.56, 6, 0, 7); g.fill(); }
    if (this.feeding) { g.strokeStyle = '#cfd5db'; g.lineWidth = 4; g.beginPath(); g.moveTo(W - 60, 10); g.lineTo(W / 2 + 6, H * 0.55); g.stroke(); }
    g.fillStyle = '#e8eef2'; g.font = '13px "IBM Plex Sans", system-ui';
    g.fillText(this.step === 'pad' ? 'First find the pad on the board (left).' : this.step === 'heat' ? (this.iron ? `Iron on: ${this.heat.toFixed(1)} s` : 'Hold the mouse button here to put the iron on.') : `Result: ${r}`, 14, H - 14);
  }
}
UI.Solder = Solder;
})(typeof globalThis !== 'undefined' ? globalThis : this);
