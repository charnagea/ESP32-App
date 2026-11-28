/* Night Shift — the field view: the post from above, the PIR's cone, whoever is walking by,
   and the photos the camera took (drawn from what the simulation says they show). */
(function (G) {
'use strict';
const SP = G.SP, UI = SP.UI, esc = UI.esc;

class Field {
  constructor(root, app) {
    this.root = root; this.app = app;
    root.innerHTML = `<div class="fieldwrap"><canvas class="field" aria-label="Top view of the post and the PIR's field of view"></canvas></div>
      <div class="photos"><h4>Photos taken <span class="fine">drawn from the simulation, not real images</span></h4><div class="strip"></div></div>`;
    this.canvas = root.querySelector('canvas'); this.strip = root.querySelector('.strip');
    this.ro = new ResizeObserver(() => this.draw(this.world)); this.ro.observe(this.canvas);
    this.shown = 0;
  }
  load(level) { this.level = level; this.world = null; this.shown = 0; this.strip.innerHTML = '<p class="fine">No photos yet.</p>'; this.draw(null); }
  draw(world) {
    this.world = world;
    const c = this.canvas, W = c.clientWidth, H = c.clientHeight; if (!W || !H) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sc = Math.min(W / 17, H / 15), ox = W * 0.18, oy = H / 2;
    const X = x => ox + x * sc, Y = y => oy + y * sc;
    const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, '#0b1712'); grd.addColorStop(1, '#0f2018'); g.fillStyle = grd; g.fillRect(0, 0, W, H);
    // vine rows (trellis wire through the post, D-11) and neighbour rows
    for (const ry of [-5, -2.5, 0, 2.5, 5]) {
      g.strokeStyle = ry === 0 ? 'rgba(180,200,170,.35)' : 'rgba(120,160,120,.18)'; g.lineWidth = ry === 0 ? 1.5 : 1;
      g.beginPath(); g.moveTo(0, Y(ry)); g.lineTo(W, Y(ry)); g.stroke();
      for (let x = -10; x < 20; x += 5) { g.fillStyle = 'rgba(160,180,150,.35)'; g.fillRect(X(x) - 2, Y(ry) - 2, 4, 4); }
      for (let x = -10; x < 20; x += 0.9) { g.fillStyle = 'rgba(70,120,70,.28)'; g.beginPath(); g.arc(X(x), Y(ry) + Math.sin(x * 3) * 3, sc * 0.18, 0, 7); g.fill(); }
    }
    // metre grid labels
    g.fillStyle = 'rgba(200,220,200,.45)'; g.font = '12px "IBM Plex Sans", system-ui, sans-serif';
    for (let m = 2; m <= 12; m += 2) g.fillText(m + ' m', X(m) - 10, H - 8);
    const pirs = world ? Array.from(world.pirs.values()) : (this.level && this.level.scene && this.level.scene.pirs || []).map(p => Object.assign({ rangeM: () => 3 + 4 * p.sens }, p));
    for (const p of pirs) {
      const r = (typeof p.rangeM === 'function' ? p.rangeM() : 5) * sc, half = SP.ASSUME.pir.angleDeg / 2 * Math.PI / 180, f = (p.facing || 0) * Math.PI / 180;
      g.beginPath(); g.moveTo(X(p.x), Y(p.y)); g.arc(X(p.x), Y(p.y), r, f - half, f + half); g.closePath();
      const hot = world && p.out;
      g.fillStyle = hot ? 'rgba(255,120,80,.28)' : (world && !p.powered ? 'rgba(120,130,140,.08)' : 'rgba(164,126,232,.16)');
      g.strokeStyle = hot ? 'rgba(255,140,90,.8)' : 'rgba(164,126,232,.5)'; g.fill(); g.stroke();
    }
    // the post
    g.fillStyle = '#c9d4cf'; g.fillRect(X(0) - 7, Y(0) - 7, 14, 14); g.strokeStyle = '#0b1712'; g.strokeRect(X(0) - 7, Y(0) - 7, 14, 14);
    g.fillStyle = 'rgba(230,240,230,.85)'; g.fillText('post', X(0) - 12, Y(0) - 12);
    // people and animals
    if (world) for (const a of world.actors) {
      if (!a.visible) continue;
      const x = X(a.x), y = Y(a.y);
      g.fillStyle = a.kind === 'animal' ? '#d8a065' : (a.still ? '#9fb7ff' : '#f2e6c9');
      if (a.kind === 'animal') { g.beginPath(); g.ellipse(x, y, 9, 5, 0, 0, 7); g.fill(); }
      else { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); g.strokeStyle = 'rgba(0,0,0,.5)'; g.stroke(); }
      g.fillStyle = 'rgba(240,240,230,.9)'; g.fillText(a.name, x + 10, y - 8);
    }
    // board status
    if (world) {
      let yy = 18;
      for (const b of world.boards.values()) {
        const st = !b.powered ? 'off' : b.state === 'sleep' ? 'deep sleep' : b.camera && b.camera.on ? 'camera on' : b.radio && b.radio.mode ? 'radio on' : b.state;
        g.fillStyle = !b.powered ? 'rgba(150,150,150,.8)' : b.state === 'sleep' ? '#7fb2ff' : '#7fe0a0';
        g.beginPath(); g.arc(14, yy - 4, 4, 0, 7); g.fill();
        g.fillStyle = 'rgba(235,240,235,.92)'; g.fillText(`${b.label}: ${st}`, 24, yy); yy += 18;
      }
      if (world.modem) { g.fillStyle = world.modem.state === 'off' ? 'rgba(150,150,150,.8)' : '#ffb067'; g.beginPath(); g.arc(14, yy - 4, 4, 0, 7); g.fill(); g.fillStyle = 'rgba(235,240,235,.92)'; g.fillText('Modem: ' + world.modem.state, 24, yy); }
    } else { g.fillStyle = 'rgba(235,240,235,.7)'; g.fillText('Upload to start the night.', 14, 20); }
    this.drawPhotos(world);
  }
  drawPhotos(world) {
    const caps = world && world.telemetry.captures ? world.telemetry.captures : [];
    if (caps.length === this.shown) return;
    this.shown = caps.length;
    const last = caps.slice(-14);
    this.strip.innerHTML = '';
    for (const cp of last) {
      const fig = document.createElement('figure');
      const cv = document.createElement('canvas'); cv.width = 160; cv.height = 120;
      UI.drawPhoto(cv, cp.meta, world);
      const cap = document.createElement('figcaption');
      cap.textContent = `${fmtT(cp.t)} · ${(cp.bytes / 1024).toFixed(0)} KB${cp.dark ? ' · dark' : ''}${cp.meta && cp.meta.actors.length ? ' · ' + cp.meta.actors.map(a => a.name).join(', ') : ''}`;
      fig.append(cv, cap); this.strip.append(fig);
    }
  }
}
function fmtT(us) { const s = us / 1e6; const d = Math.floor(s / 86400); const r = s - d * 86400; const h = Math.floor(r / 3600), m = Math.floor(r / 60) % 60, ss = Math.floor(r % 60); return (d ? `day ${d + 1} ` : '') + (h ? h + ':' : '') + String(m).padStart(h ? 2 : 1, '0') + ':' + String(ss).padStart(2, '0'); }
UI.fmtT = fmtT;
/* A stand-in picture: the camera looks along the PIR's direction (about 70° wide [E]). */
UI.drawPhoto = (cv, meta, world) => {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  if (!meta || meta.dark) { g.fillStyle = '#050605'; g.fillRect(0, 0, W, H); g.fillStyle = '#3a3f3a'; g.font = '11px system-ui'; g.fillText('dark frame', 8, H - 8); return; }
  const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#26334a'); sky.addColorStop(0.55, '#3c4a3e'); sky.addColorStop(1, '#2a3526'); g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(140,170,120,.5)'; for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(0, H * 0.55 + i * 9); g.lineTo(W, H * 0.5 + i * 13); g.stroke(); }
  const pir = world && world.pirs.get(meta.face);
  const facing = pir ? pir.facing : 0, fov = 70;
  for (const a of meta.actors || []) {
    const px = pir ? pir.x : 0, py = pir ? pir.y : 0;
    const d = Math.hypot(a.x - px, a.y - py) || 0.1;
    let ang = Math.atan2(a.y - py, a.x - px) * 180 / Math.PI - facing; ang = ((ang + 540) % 360) - 180;
    if (Math.abs(ang) > fov / 2 + 5) continue;
    const x = W / 2 + ang / (fov / 2) * W / 2, h = Math.min(H * 0.9, H * 1.6 / d), y = H * 0.62 + 10 / d;
    g.fillStyle = 'rgba(15,15,18,.92)';
    if (a.kind === 'animal') { g.beginPath(); g.ellipse(x, y, h * 0.35, h * 0.15, 0, 0, 7); g.fill(); }
    else { g.beginPath(); g.arc(x, y - h * 0.82, h * 0.1, 0, 7); g.fill(); g.fillRect(x - h * 0.12, y - h * 0.72, h * 0.24, h * 0.72); }
  }
};
UI.Field = Field;
})(typeof globalThis !== 'undefined' ? globalThis : this);
