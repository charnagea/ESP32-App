/* Night Shift — the game itself: levels, editor, Tools menu, upload and run, serial monitor,
   objectives, the real-world card, saving, and the take-home files. */
(function (G) {
'use strict';
const SP = G.SP, Game = SP.Game, UI = SP.UI, esc = UI.esc;
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const today = () => new Date().toISOString().slice(0, 10);
const SAVE_KEY = 'nightshift.save.v1';

const S = {
  save: { v: 1, current: null, settings: { speed: {}, monitorBaud: 115200, lineEnding: '\n' }, levels: {} },
  level: null, player: null, slot: null,
  sketchId: null, file: null, docs: new Map(),
  run: null, results: null, compiled: null,
  db: null, uid: null, desktop: null, downloads: null,
};
const levelOrder = () => Game.levels.slice().sort((a, b) => a.chapter - b.chapter || Game.levels.indexOf(a) - Game.levels.indexOf(b));

/* ---------------- saving ---------------- */
function slotFor(level) {
  let s = S.save.levels[level.id];
  if (!s) s = S.save.levels[level.id] = { done: false, records: {}, checks: {}, hints: 0, attempts: 0, files: {}, tools: {}, wires: [], props: {} };
  return s;
}
function playerFromSlot(level, slot) {
  const p = Game.freshPlayer(level);
  for (const [sid, files] of Object.entries(slot.files || {})) if (p.files[sid]) Object.assign(p.files[sid], files);
  for (const [sid, t] of Object.entries(slot.tools || {})) if (p.tools[sid]) Object.assign(p.tools[sid], t);
  p.wires = (slot.wires || []).map(w => ({ a: w.a, b: w.b }));
  p.props = JSON.parse(JSON.stringify(slot.props || {}));
  return p;
}
/* keep only what differs from the level's starting point */
function slotFromPlayer(level, p, slot) {
  slot.files = {};
  for (const sk of level.sketches || []) for (const [f, txt] of Object.entries(p.files[sk.id] || {})) {
    if ((sk.readonly || []).includes(f)) continue;
    if (txt !== sk.files[f]) (slot.files[sk.id] = slot.files[sk.id] || {})[f] = txt;
  }
  slot.tools = JSON.parse(JSON.stringify(p.tools)); slot.wires = p.wires.map(w => ({ a: w.a, b: w.b })); slot.props = JSON.parse(JSON.stringify(p.props));
  slot.savedAt = Date.now();
}
let saveTimer = null; const dirtyLevels = new Set(); let metaDirty = false;
function persist(levelId) {
  if (levelId) dirtyLevels.add(levelId); else metaDirty = true;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S.save)); } catch (e) { /* storage may be unavailable */ }
  clearTimeout(saveTimer); saveTimer = setTimeout(flushDb, 1500);
  setSaveState('Saved on this device' + (S.db ? '; syncing…' : ''));
}
function commitPlayer() { if (!S.level || !S.player) return; slotFromPlayer(S.level, S.player, S.slot); persist(S.level.id); }
let writing = false;
async function flushDb() {
  if (!S.db || !S.uid || writing) return;
  writing = true;
  try {
    const col = S.db.collection('data/users/' + S.uid);
    for (const id of Array.from(dirtyLevels)) { dirtyLevels.delete(id); await col.doc('lvl_' + id).set({ v: 1, slot: S.save.levels[id] }); }
    if (metaDirty || true) { metaDirty = false; await col.doc('meta').set({ v: 1, current: S.save.current, settings: S.save.settings }); }
    setSaveState('Saved to your account');
  } catch (e) { setSaveState('Saved on this device only (' + (e && e.code || 'sync failed') + ')'); }
  writing = false;
  if (dirtyLevels.size) { clearTimeout(saveTimer); saveTimer = setTimeout(flushDb, 1500); }
}
function setSaveState(t) { const el = $('#savestate'); if (el) el.textContent = t; }
async function connectDb() {
  try {
    if (!G.claude || !G.claude.use) return;
    const [db, user] = await Promise.all([G.claude.use('db'), G.claude.use('user')]);
    if (!db || !user) { setSaveState('Saved on this device (sign in to sync)'); return; }
    const uid = await user.id(); if (!uid) return;
    const col = db.collection('data/users/' + uid);
    const timer = setTimeout(() => setSaveState('Saved on this device; your account is not answering yet'), 10000);
    const snap = await col.get(); clearTimeout(timer);
    let changed = false;
    for (const d of snap.docs) {
      const body = d.data() || {};
      if (d.id === 'meta') { if (!S.save.current && body.current) { S.save.current = body.current; changed = true; } if (body.settings) S.save.settings = Object.assign(S.save.settings, body.settings); continue; }
      if (!/^lvl_/.test(d.id) || !body.slot) continue;
      const id = d.id.slice(4), local = S.save.levels[id];
      if (!local || (body.slot.savedAt || 0) > (local.savedAt || 0)) { S.save.levels[id] = body.slot; changed = true; }
      else if ((local.savedAt || 0) > (body.slot.savedAt || 0)) dirtyLevels.add(id);
    }
    S.db = db; S.uid = uid;
    setSaveState('Saved to your account');
    if (changed) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S.save)); } catch (e) {} if (!S.run) openLevel(S.save.current || levelOrder()[0].id, true); renderNav(); }
    if (dirtyLevels.size) flushDb();
  } catch (e) { setSaveState('Saved on this device only'); }
}

/* ---------------- toasts and dialogs ---------------- */
function toast(t, ms) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { el.hidden = true; }, ms || 3200); }
function dialog(html, buttons) {
  const d = $('#dlg'); const box = $('.box', d);
  box.innerHTML = html + `<div class="sidebtns">${(buttons || [{ label: 'Close' }]).map((b, i) => `<button data-i="${i}" class="${b.primary ? 'primary' : ''}">${esc(b.label)}</button>`).join('')}</div>`;
  d.hidden = false;
  $$('[data-i]', box).forEach(btn => btn.onclick = () => { const b = (buttons || [{}])[+btn.dataset.i]; d.hidden = true; if (b && b.act) b.act(); });
}

/* ---------------- navigation ---------------- */
function renderNav() {
  const nav = $('#nav'); let h = '';
  for (const ch of Game.chapters) {
    const lv = levelOrder().filter(l => l.chapter === ch.n);
    const done = lv.filter(l => (S.save.levels[l.id] || {}).done).length;
    h += `<h3 title="${esc(ch.blurb)}"><span>${ch.n}. ${esc(ch.title)}</span><span class="fine">${done}/${lv.length}</span></h3>`;
    for (const l of lv) { const sl = S.save.levels[l.id] || {}; h += `<button data-lv="${esc(l.id)}" class="${l === S.level ? 'cur ' : ''}${sl.done ? 'done' : ''}"><span class="mark">${sl.done ? '✓' : '·'}</span><span>${esc(l.title)}</span></button>`; }
  }
  nav.innerHTML = h;
  $$('[data-lv]', nav).forEach(b => b.onclick = () => openLevel(b.dataset.lv));
}

/* ---------------- opening a level ---------------- */
function openLevel(id, quiet) {
  stopRun();
  const level = Game.level(id) || levelOrder()[0];
  S.level = level; S.slot = slotFor(level); S.player = playerFromSlot(level, S.slot);
  S.save.current = level.id; persist();
  S.results = null; S.compiled = null; S.docs = new Map();
  $('#lvlname').textContent = `Chapter ${level.chapter} · ${level.title}`;
  document.title = `Night Shift — ${level.title}`;
  S.sketchId = (level.sketches || []).length ? level.sketches[0].id : null; S.file = S.sketchId ? level.sketches[0].main : null;
  if (level.kind === 'calc' && !S.player.props.calc) S.player.props.calc = Object.fromEntries(level.calc.fields.map(f => [f.id, f.value]));
  $('#dock').hidden = !level.scene && !S.sketchId;
  renderNav(); renderMission(); renderTabs(); renderTools(); renderSide(); renderDock(true);
  if (S.sketchId) { renderFiles(); showFile(); }
  if (level.bench) S.bench.load(level, S.player);
  if (level.scene) S.field.load(level);
  if (level.kind === 'solder') S.solder.load(level, S.player);
  if (level.kind === 'calc') renderCalc();
  if (level.kind === 'export') renderExport();
  showTab(level.kind === 'solder' ? 'solder' : level.kind === 'calc' ? 'calc' : level.kind === 'export' ? 'export' : 'mission');
  setClock('');
}
function renderTabs() {
  const L = S.level, t = $('#tabs');
  const tabs = [['mission', 'Mission']];
  if ((L.sketches || []).length) tabs.push(['code', 'Code']);
  if (L.bench) tabs.push(['bench', 'Bench']);
  if (L.scene && (L.scene.pirs || L.scene.actors)) tabs.push(['field', 'Field']);
  if (L.kind === 'solder') tabs.push(['solder', 'Solder']);
  if (L.kind === 'calc') tabs.push(['calc', 'Calculate']);
  if (L.kind === 'export') tabs.push(['export', 'Take home']);
  t.innerHTML = tabs.map(([k, n]) => `<button data-tab="${k}">${n}</button>`).join('');
  $$('[data-tab]', t).forEach(b => b.onclick = () => showTab(b.dataset.tab));
}
function showTab(k) {
  $$('#tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === k));
  $$('.pane').forEach(p => { p.hidden = p.dataset.pane !== k; });
  if (k === 'code' && S.cm) setTimeout(() => S.cm.refresh(), 0);
  if (k === 'field') S.field.draw(S.run ? S.run.run.world : null);
  if (k === 'bench' && S.level.bench) S.bench.render();
}
function renderMission() {
  const L = S.level, ch = Game.chapters.find(c => c.n === L.chapter);
  const idx = levelOrder().indexOf(L), prev = levelOrder()[idx - 1], next = levelOrder()[idx + 1];
  $('#mission').innerHTML = `<div class="mission">
    <p class="fine">Chapter ${L.chapter}: ${esc(ch.title)} — ${esc(ch.blurb)}</p>
    <h2 style="font-size:34px;margin:4px 0 12px">${esc(L.title)}</h2>
    <p class="story">${esc(L.story)}</p>
    <div class="task"><h3>Your task</h3><div>${L.task}</div>${(L.runs || []).length ? `<ul class="runs">${L.runs.map(r => `<li>${esc(r.label)}</li>`).join('')}</ul>` : ''}</div>
    <h3 style="font-size:20px;margin:6px 0 8px">New words</h3>
    <div class="concepts">${(L.concepts || []).map(c => `<div class="concept"><h4>${esc(c.term)}</h4><div>${c.html}</div></div>`).join('')}</div>
    <div class="sidebtns" style="margin-top:20px">${prev ? `<button data-go="${esc(prev.id)}">← ${esc(prev.title)}</button>` : ''}${(L.sketches || []).length ? '<button class="primary" data-goto="code">Open the code</button>' : ''}${next ? `<button data-go="${esc(next.id)}">${esc(next.title)} →</button>` : ''}</div>
  </div>`;
  $$('[data-go]', $('#mission')).forEach(b => b.onclick = () => openLevel(b.dataset.go));
  $$('[data-goto]', $('#mission')).forEach(b => b.onclick = () => showTab(b.dataset.goto));
}

/* ---------------- code editor ---------------- */
function sketch() { return (S.level.sketches || []).find(s => s.id === S.sketchId); }
function renderFiles() {
  const el = $('#filetabs'); let h = '';
  for (const sk of S.level.sketches) {
    h += `<span class="sk">${esc(sk.name)} → ${esc(Game.BOARD_NAMES[sk.board])}, ${esc(Game.PORTS[sk.target])}</span>`;
    const names = [sk.main].concat(Object.keys(sk.files).filter(f => f !== sk.main));
    for (const f of names) h += `<button data-sk="${esc(sk.id)}" data-f="${esc(f)}" class="${sk.id === S.sketchId && f === S.file ? 'on' : ''}">${esc(f)}${(sk.readonly || []).includes(f) ? ' <span class="ro">(read-only)</span>' : ''}</button>`;
  }
  for (const gv of S.level.given || []) h += `<span class="sk">given: ${esc(gv.main)} on ${esc(gv.target)}</span><button data-given="${esc(gv.target)}">view</button>`;
  h += `<span style="flex:1"></span><button class="ghost" id="resetcode" title="Put this file back to how the level started">Reset file</button>`;
  el.innerHTML = h;
  $$('[data-f]', el).forEach(b => b.onclick = () => { S.sketchId = b.dataset.sk; S.file = b.dataset.f; renderFiles(); showFile(); renderTools(); });
  $$('[data-given]', el).forEach(b => b.onclick = () => { const gv = S.level.given.find(g => g.target === b.dataset.given); dialog(`<h3>Given firmware on ${esc(gv.target)} (${esc(gv.main)})</h3><p class="fine">This runs on the other board in this level. Read it; you don't edit it here.</p><pre class="mono" style="white-space:pre-wrap">${esc(gv.files[gv.main])}</pre>`); });
  $('#resetcode').onclick = () => dialog('<h3>Reset this file?</h3><p>Your changes to this file are replaced by the level\'s starting code.</p>', [{ label: 'Reset', primary: true, act: () => { const sk = sketch(); S.player.files[sk.id][S.file] = sk.files[S.file]; S.docs.delete(sk.id + '/' + S.file); showFile(); commitPlayer(); } }, { label: 'Cancel' }]);
}
function showFile() {
  const sk = sketch(); if (!sk) return;
  const key = sk.id + '/' + S.file, ro = (sk.readonly || []).includes(S.file);
  const text = S.player.files[sk.id][S.file];
  if (S.cm) {
    let doc = S.docs.get(key);
    if (!doc) { doc = G.CodeMirror.Doc(text, 'text/x-c++src'); S.docs.set(key, doc); }
    S.cm.swapDoc(doc); S.cm.setOption('readOnly', ro ? 'nocursor' : false);
    markProblems(); setTimeout(() => S.cm.refresh(), 0);
  } else { const ta = $('#plain'); ta.value = text; ta.readOnly = ro; }
}
function syncEditor() { /* edits flow into player.files on every change */ }
function onEdit() {
  const sk = sketch(); if (!sk) return;
  S.player.files[sk.id][S.file] = S.cm ? S.cm.getValue() : $('#plain').value;
  clearTimeout(onEdit.t); onEdit.t = setTimeout(commitPlayer, 800);
}
function markProblems() {
  if (!S.cm) return;
  const doc = S.cm.getDoc();
  for (let i = 0; i < doc.lineCount(); i++) { S.cm.removeLineClass(i, 'background', 'cm-errline'); S.cm.removeLineClass(i, 'background', 'cm-warnline'); }
  const c = S.compiled && S.compiled[S.sketchId]; if (!c) return;
  for (const e of c.errors || []) if (e.at && e.at.file === S.file) S.cm.addLineClass(e.at.line - 1, 'background', 'cm-errline');
  for (const w of c.warnings || []) if (w.at && w.at.file === S.file) S.cm.addLineClass(w.at.line - 1, 'background', 'cm-warnline');
}

/* ---------------- Tools menu ---------------- */
function renderTools() {
  const sk = sketch(), box = $('#toolsel');
  if (!sk) { box.innerHTML = '<span class="fine">No sketch in this level</span>'; $('#verify').disabled = $('#upload').disabled = true; return; }
  $('#verify').disabled = $('#upload').disabled = false;
  const t = S.player.tools[sk.id];
  const ports = Object.entries(Game.PORTS).filter(([id]) => S.level.scene && S.level.scene.boards.some(b => b.id === id)).map(([, p]) => p);
  box.innerHTML = `${(S.level.sketches.length > 1) ? `<label>Sketch <select id="t-sk">${S.level.sketches.map(s => `<option value="${esc(s.id)}" ${s.id === sk.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>` : ''}
    <label>Board <select id="t-board"><option value="xiao" ${t.board === 'xiao' ? 'selected' : ''}>XIAO_ESP32S3</option><option value="lilygo" ${t.board === 'lilygo' ? 'selected' : ''}>ESP32 Wrover Module</option></select></label>
    <label>Port <select id="t-port">${ports.map(p => `<option ${p === t.port ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
    ${t.board === 'xiao' ? `<label>PSRAM <select id="t-psram"><option value="0" ${!t.psram ? 'selected' : ''}>Disabled</option><option value="1" ${t.psram ? 'selected' : ''}>OPI PSRAM</option></select></label>
    <label>USB CDC On Boot <select id="t-cdc"><option value="1" ${t.cdc !== false ? 'selected' : ''}>Enabled</option><option value="0" ${t.cdc === false ? 'selected' : ''}>Disabled</option></select></label>` : ''}`;
  const on = (id, f) => { const el = $(id, box); if (el) el.onchange = () => { f(el.value); commitPlayer(); renderTools(); }; };
  on('#t-sk', v => { S.sketchId = v; S.file = sketch().main; renderFiles(); showFile(); });
  on('#t-board', v => { t.board = v; });
  on('#t-port', v => { t.port = v; });
  on('#t-psram', v => { t.psram = v === '1'; });
  on('#t-cdc', v => { t.cdc = v === '1'; });
}

/* ---------------- output dock ---------------- */
const out = {
  clear() { $('#d-output').innerHTML = ''; },
  line(t, cls) { const el = document.createElement('div'); if (cls) el.className = cls; el.textContent = t; const box = $('#d-output'); box.append(el); if (box.childElementCount > 1500) box.firstChild.remove(); box.scrollTop = box.scrollHeight; },
};
let dockTab = 'output', serialBoard = null;
function renderDock(reset) {
  const L = S.level, boards = (L.scene && L.scene.boards) || [];
  if (reset) { serialBoard = boards.length ? (boards.find(b => b.power === 'usb') || boards[0]).id : null; S.shownLines = {}; }
  $('#docktabs').innerHTML = `<button data-d="output">Output</button>${boards.map(b => `<button data-d="serial" data-b="${esc(b.id)}">Serial: ${esc(b.label)}</button>`).join('')}${L.scene ? '<button data-d="power">Power</button>' : ''}
    <span class="grow"></span><label class="fine">Monitor <select id="baud">${[9600, 115200, 921600].map(b => `<option ${b === S.save.settings.monitorBaud ? 'selected' : ''}>${b}</option>`).join('')}</select> baud</label>
    <button class="ghost" id="bigdock" title="Taller dock">⇕</button>`;
  $$('#docktabs [data-d]').forEach(b => b.onclick = () => { dockTab = b.dataset.d; if (b.dataset.b) serialBoard = b.dataset.b; renderDock(); });
  $('#baud').onchange = e => { S.save.settings.monitorBaud = +e.target.value; persist(); refreshSerial(true); };
  $('#bigdock').onclick = () => $('#dock').classList.toggle('big');
  $$('#docktabs [data-d]').forEach(b => b.classList.toggle('on', b.dataset.d === dockTab && (!b.dataset.b || b.dataset.b === serialBoard)));
  $('#d-output').hidden = dockTab !== 'output'; $('#d-serial').hidden = dockTab !== 'serial'; $('#d-power').hidden = dockTab !== 'power';
  $('#serialin').hidden = dockTab !== 'serial';
  if (dockTab === 'serial') refreshSerial(true);
  if (dockTab === 'power') drawPower();
}
function garble(text, seed) { let s = seed || 7, o = ''; for (const ch of text) { s = (s * 1103515245 + 12345) & 0x7fffffff; o += ch === ' ' ? ' ' : String.fromCharCode(0x2591 + (s % 6)) ; if (s % 3 === 0) o += String.fromCharCode(0xbf + (s % 40)); } return o; }
function refreshSerial(full) {
  if (dockTab !== 'serial' || !S.run || !serialBoard) { if (full) $('#d-serial').innerHTML = S.run ? '' : '<span class="fine">Upload to see what the board prints.</span>'; return; }
  const b = S.run.run.boards[serialBoard]; if (!b) return;
  const box = $('#d-serial');
  if (full) { box.innerHTML = ''; S.shownLines[serialBoard] = 0; }
  const from = S.shownLines[serialBoard] || 0, lines = b.monitor;
  const start = Math.max(from, lines.length - 1500);
  const bad = b.model === 'lilygo' && b.consoleBaud && b.consoleBaud !== S.save.settings.monitorBaud;
  const frag = document.createDocumentFragment();
  for (let i = start; i < lines.length; i++) {
    const l = lines[i], el = document.createElement('div');
    if (l.hidden) el.className = 'hid';
    const t = document.createElement('span'); t.className = 't'; t.textContent = UI.fmtT(l.t);
    el.append(t, document.createTextNode(bad ? garble(l.text, i + 1) : l.text)); frag.append(el);
  }
  box.append(frag); S.shownLines[serialBoard] = lines.length;
  while (box.childElementCount > 1500) box.firstChild.remove();
  box.scrollTop = box.scrollHeight;
}
function drawPower() {
  const box = $('#d-power');
  if (!S.run) { box.innerHTML = '<span class="fine">Current and battery voltage appear here during a run.</span>'; return; }
  const w = S.run.run.world;
  if (!box.querySelector('canvas')) box.innerHTML = '<div class="pstats"></div><canvas class="powerchart"></canvas>';
  const cv = box.querySelector('canvas'), W = cv.clientWidth, H = cv.clientHeight || 150; if (!W) return;
  const dpr = window.devicePixelRatio || 1; cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const sm = w.telemetry.samples; const bat = w.battery;
  box.querySelector('.pstats').innerHTML = bat ? `<span>Battery <b>${bat.terminalV().toFixed(3)} V</b></span><span>used <b>${bat.usedMah.toFixed(2)} mAh</b></span><span>peak <b>${w.telemetry.maxA.toFixed(2)} A</b></span><span>lowest <b>${w.telemetry.lowV < 9 ? w.telemetry.lowV.toFixed(2) : '—'} V</b></span><span>modem/camera overlaps <b>${w.telemetry.camOverlaps || 0}</b></span><span>protection trips <b>${w.telemetry.trips}</b></span><span class="fine">all [E]/[DS] model figures — not measurements</span>` : '<span class="fine">No battery in this scene: the boards run on USB.</span>';
  if (!sm.length) return;
  const t0 = sm[0].t, t1 = Math.max(w.now, t0 + 1), X = t => 40 + (t - t0) / (t1 - t0) * (W - 50);
  const ly = ma => { const v = Math.log10(Math.max(0.01, ma)); return H - 16 - (v + 2) / 5.5 * (H - 26); };
  g.strokeStyle = '#26392f'; g.fillStyle = '#5f7366'; g.font = '11px "IBM Plex Mono", monospace';
  for (const m of [0.1, 1, 10, 100, 1000]) { const y = ly(m); g.beginPath(); g.moveTo(40, y); g.lineTo(W, y); g.stroke(); g.fillText(m >= 1000 ? '1 A' : m + ' mA', 2, y + 4); }
  g.strokeStyle = '#a985f0'; g.lineWidth = 1.5; g.beginPath();
  sm.forEach((s, i) => { const x = X(s.t), y = ly(s.ma); if (i) { g.lineTo(x, ly(sm[i - 1].ma)); g.lineTo(x, y); } else g.moveTo(x, y); }); g.lineTo(X(w.now), ly(sm[sm.length - 1].ma)); g.stroke();
}

/* ---------------- verify, upload, run ---------------- */
function compileAll(verifyOnly) {
  out.clear();
  const L = S.level, c = Game.compileAll(L, S.player); S.compiled = c;
  let ok = true;
  for (const sk of L.sketches) {
    const r = c[sk.id], t = S.player.tools[sk.id];
    out.line(`Compiling ${sk.name} for ${Game.BOARD_NAMES[t.board]} (simulated esp32 core 3.3.8)…`, 'ev');
    for (const w of r.warnings || []) out.line(`${w.at ? `${w.at.file}:${w.at.line}:${w.at.col}: ` : ''}warning: ${w.message}`, 'warn');
    if (!r.ok) { ok = false; for (const e of r.errors) out.line(`${e.at ? `${e.at.file}:${e.at.line}:${e.at.col}: ` : ''}error: ${e.message}`, 'err'); out.line(`exit status 1 — Compilation error in ${sk.name}`, 'err'); }
    else out.line(`Done. Global variables: ${r.sizes ? r.sizes.data : '?'} bytes; RTC memory: ${r.sizes ? r.sizes.rtc : '?'} bytes.`, 'ok');
  }
  markProblems();
  if (!ok) { dockTab = 'output'; renderDock(); const e = Object.values(c).find(x => !x.ok); const at = e.errors[0] && e.errors[0].at; if (at) { const sk = L.sketches.find(s => Object.keys(s.files).includes(at.file)); if (sk) { S.sketchId = sk.id; S.file = at.file; renderFiles(); showFile(); showTab('code'); if (S.cm) S.cm.setCursor({ line: at.line - 1, ch: Math.max(0, at.col - 1) }); } } }
  return ok;
}
function upload() {
  stopRun();
  commitPlayer();
  dockTab = 'output'; renderDock();
  if (!compileAll()) { setObjectives(S.level.objectives.map(o => ({ id: o.id, text: o.text, pass: false, detail: 'does not compile yet' }))); return; }
  const L = S.level;
  for (const sk of L.sketches) {
    const t = S.player.tools[sk.id];
    out.line(`Uploading ${sk.name} to ${t.port}…`, 'ev');
    const prob = Game.uploadProblem(L, sk, t, L.scene);
    if (prob) { prob.split('\n').forEach(x => out.line(x, 'err')); out.line('Failed uploading: uploading error: exit status 2', 'err'); return; }
    const bs = L.scene.boards.find(b => b.id === sk.target);
    out.line('Connecting....'); out.line(`Chip is ${Game.CHIP_NAMES[bs.model]} (simulated)`); out.line('Writing… (100 %)'); out.line('Hard resetting via RTS pin...');
    if (bs.power === 'circuit' && bs.model === 'xiao') out.line('Uploaded over USB with the XIAO off the riser, then put back on the bench (never USB while it is wired to the riser: S-07).', 'warn');
  }
  S.slot.attempts = (S.slot.attempts || 0) + 1; persist(S.level.id);
  startRun(0, []);
}
function startRun(i, done) {
  const L = S.level;
  const run = Game.buildRun(L, S.player, S.compiled, i, {});
  if (run.problems.length) for (const p of run.problems) out.line(`Bench check: ${p.msg}`, p.severity === 'damage' ? 'err' : p.severity === 'warn' ? 'warn' : 'ev');
  if (run.damage.length) {
    out.line('Power-on stopped: in real life something would have been damaged. Fix the wiring on the Bench tab.', 'err');
    setObjectives(L.objectives.map(o => ({ id: o.id, text: o.text, pass: false, detail: o.id === 'safe' ? run.damage[0].msg : 'not run: the bench check failed' })));
    showTab('bench'); return;
  }
  const label = run.label || ''; if (label) out.line(label, 'ev');
  const sp = S.save.settings.speed[L.id] !== undefined ? S.save.settings.speed[L.id] : (L.scene.speed || 1);
  $('#speed').value = String(sp);
  S.run = { run, index: i, done, last: performance.now(), paused: false, lastUi: 0 };
  S.shownLines = {};
  for (const b of Object.values(run.boards)) for (const w of (b.vm && b.vm.runtimeWarnings) || []) out.line(`${b.label}: ${w}`, 'warn');
  run.world.listeners.push(e => { if (/crash|trip|empty|overlap|sleep-forever|internal-error/.test(e.kind)) out.line(`${UI.fmtT(e.t)}  ${e.board}: ${e.detail}`, e.kind === 'crash' || e.kind === 'trip' || e.kind === 'internal-error' ? 'err' : 'warn'); });
  if (S.level.bench) S.bench.setLive(run.world);
  setObjectives(L.objectives.map(o => ({ id: o.id, text: o.text, pass: null, detail: '' })));
  $('#pause').disabled = $('#stop').disabled = false;
  if (dockTab === 'output' && L.scene.boards.some(b => b.power === 'usb')) { dockTab = 'serial'; serialBoard = (L.scene.boards.find(b => b.power === 'usb') || L.scene.boards[0]).id; }
  renderDock();
  requestAnimationFrame(frame);
}
function frame(ts) {
  const R = S.run; if (!R || R.paused) return;
  const dt = Math.min(100, ts - R.last); R.last = ts;
  const run = R.run, w = run.world;
  const sp = $('#speed').value;
  const target = sp === 'max' ? run.dur : Math.min(run.dur, w.now + dt * 1000 * Number(sp));
  try { w.runUntil(target, 14); } catch (e) { out.line('Simulator error: ' + (e && e.message || e), 'err'); stopRun(); return; }
  setClock(`${(S.level.runs || []).length > 1 ? `run ${R.index + 1}/${S.level.runs.length} · ` : ''}${UI.fmtT(w.now)}`, w.now / run.dur);
  if (ts - R.lastUi > 120) {
    R.lastUi = ts;
    refreshSerial(false);
    if (S.level.bench) S.bench.applyLive();
    if (!$('[data-pane=field]').hidden) S.field.draw(w);
    if (dockTab === 'power') drawPower();
  }
  if (w.now >= run.dur) { finishRun(); return; }
  requestAnimationFrame(frame);
}
function finishRun() {
  const R = S.run; refreshSerial(false); if (S.level.bench) S.bench.applyLive(); S.field.draw(R.run.world); drawPower();
  R.done.push(R.run);
  const n = Math.max(1, (S.level.runs || []).length);
  if (R.done.length < n) { startRun(R.index + 1, R.done); return; }
  const res = Game.evaluate(S.level, S.player, S.compiled, R.done);
  setObjectives(res);
  $('#pause').disabled = true;
  if (res.every(r => r.pass)) levelPassed(); else out.line(`${res.filter(r => !r.pass).length} objective(s) not met yet — see the right-hand panel.`, 'warn');
}
function stopRun() { if (S.run) S.run.paused = true; S.run = null; $('#pause') && ($('#pause').disabled = true); }
function setClock(t, f) { $('#clock').textContent = t; $('#prog').style.width = ((f || 0) * 100).toFixed(1) + '%'; }
function levelPassed() {
  const first = !S.slot.done; S.slot.done = true; S.slot.doneAt = today(); persist(S.level.id); renderNav();
  out.line('All objectives met. Shift complete.', 'ok');
  const next = levelOrder()[levelOrder().indexOf(S.level) + 1];
  $('#banner').innerHTML = `<div class="banner"><h3>Shift complete${first ? '' : ' (again)'}</h3><p>Now the real thing: the card below says what to do on your bench and what to write down.</p>${next ? `<button class="primary" id="gonext">Next: ${esc(next.title)} →</button>` : ''}</div>`;
  const b = $('#gonext'); if (b) b.onclick = () => openLevel(next.id);
}

/* ---------------- right panel ---------------- */
function setObjectives(list) {
  S.results = list;
  $('#objectives').innerHTML = list.map(o => `<li class="${o.pass === true ? 'pass' : o.pass === false ? 'fail' : ''}"><span class="st">${o.pass === true ? '✓' : o.pass === false ? '✗' : '·'}</span><span>${esc(o.text)}</span>${o.detail ? `<span class="why">${esc(o.detail)}</span>` : ''}</li>`).join('');
}
function renderSide() {
  const L = S.level, sl = S.slot;
  $('#banner').innerHTML = sl.done ? '<div class="banner"><h3>Done</h3><p class="fine">You finished this level' + (sl.doneAt ? ' on ' + esc(sl.doneAt) : '') + '. Run it again any time.</p></div>' : '';
  setObjectives(L.objectives.map(o => ({ id: o.id, text: o.text, pass: null })));
  if (L.kind === 'solder' || L.kind === 'calc' || L.kind === 'export') liveEvaluate();
  const shown = Math.min(sl.hints || 0, (L.hints || []).length);
  $('#hints').innerHTML = `<h2>Hints</h2>${shown ? `<ol class="hintlist">${L.hints.slice(0, shown).map(h => `<li>${h}</li>`).join('')}</ol>` : '<p class="fine">Stuck? Take one hint at a time.</p>'}
    <div class="sidebtns">${shown < (L.hints || []).length ? '<button id="hintbtn">Show a hint</button>' : ''}${L.solution && (L.solution.sketches || L.solution.wires) ? '<button class="ghost" id="solbtn">Solution…</button>' : ''}</div>`;
  const hb = $('#hintbtn'); if (hb) hb.onclick = () => { sl.hints = shown + 1; persist(L.id); renderSide(); };
  const sb = $('#solbtn'); if (sb) sb.onclick = showSolution;
  renderReal();
}
function showSolution() {
  const L = S.level, sol = L.solution;
  let h = '<h3>One working solution</h3><p class="fine">Try the hints first: you learn more from the error messages than from this. Loading it replaces your code (and wires) for this level.</p>';
  for (const [sid, files] of Object.entries(sol.sketches || {})) for (const [f, txt] of Object.entries(files)) h += `<h4>${esc(f)}</h4><pre class="mono" style="white-space:pre-wrap">${esc(txt)}</pre>`;
  if (sol.wires) h += `<h4>Wires</h4><ul>${sol.wires.map(([a, b]) => `<li>${esc(a)} → ${esc(b)}</li>`).join('')}</ul>`;
  if (sol.tools) h += `<p>Tools: ${esc(JSON.stringify(sol.tools))}</p>`;
  if (sol.props) h += `<p>Settings: ${esc(JSON.stringify(sol.props))}</p>`;
  dialog(h, [{ label: 'Load it', primary: true, act: () => { S.player = Game.solutionPlayer(L); slotFromPlayer(L, S.player, S.slot); persist(L.id); openLevel(L.id); toast('Solution loaded. Press Upload to watch it work.'); } }, { label: 'Close' }]);
}
function renderReal() {
  const r = S.level.real, el = $('#real');
  if (!r) { el.innerHTML = ''; return; }
  const sl = S.slot;
  el.innerHTML = `<div class="real"><h3>On your real bench: ${esc(r.title)}</h3><div class="item">${esc(r.item)}</div>
    ${r.warning ? `<div class="warnbox"><b>WARNING.</b> ${esc(r.warning)}</div>` : ''}
    ${(r.tools || []).length ? `<div><b>You need</b><ul>${r.tools.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
    ${(r.actions || []).length ? `<div><b>Do</b><ol>${r.actions.map((a, i) => `<li><label><input type="checkbox" data-ck="${i}" ${sl.checks[i] ? 'checked' : ''}> ${esc(a)}</label></li>`).join('')}</ol></div>` : ''}
    ${(r.expect || []).length ? `<div><b>Expect</b><table>${r.expect.map(x => `<tr><td>${esc(x.what)}</td><td>${esc(x.value)} <span class="lab">${esc(x.label)}</span></td><td class="fine">${esc(x.source)}</td></tr>`).join('')}</table></div>` : ''}
    ${(r.record || []).length ? `<div class="rec"><b>Write down</b>${r.record.map(x => { const v = sl.records[x.id] || {}; return `<label>${esc(x.label)}${x.unit ? ' (' + esc(x.unit) + ')' : ''}<span class="pair"><input type="text" data-rec="${esc(x.id)}" value="${esc(v.value || '')}"><input type="date" data-recd="${esc(x.id)}" value="${esc(v.date || '')}" aria-label="Date measured"></span></label>`; }).join('')}<p class="fine">Date each reading by the day you took it (lesson 23). These go into the report on the last level.</p></div>` : ''}
  </div>`;
  $$('[data-ck]', el).forEach(c => c.onchange = () => { sl.checks[c.dataset.ck] = c.checked; persist(S.level.id); });
  $$('[data-rec]', el).forEach(inp => inp.onchange = () => { const k = inp.dataset.rec; const cur = sl.records[k] || {}; cur.value = inp.value.trim(); if (!cur.date && cur.value) { cur.date = today(); $(`[data-recd="${CSS.escape(k)}"]`, el).value = cur.date; } sl.records[k] = cur; persist(S.level.id); });
  $$('[data-recd]', el).forEach(inp => inp.onchange = () => { const k = inp.dataset.recd; sl.records[k] = Object.assign(sl.records[k] || {}, { date: inp.value }); persist(S.level.id); });
}
function liveEvaluate() {
  const res = Game.evaluate(S.level, S.player, {}, []);
  setObjectives(res);
  if (res.every(r => r.pass) && !S.slot.done) levelPassed();
}

/* ---------------- calc and export levels ---------------- */
function renderCalc() {
  const L = S.level, c = S.player.props.calc = S.player.props.calc || Object.fromEntries(L.calc.fields.map(f => [f.id, f.value]));
  const el = $('#calc');
  el.innerHTML = `<div class="calc"><form>${L.calc.fields.map(f => `<label>${esc(f.label)}${f.type === 'select' ? `<select data-k="${f.id}">${f.options.map(([v, n]) => `<option value="${v}" ${+c[f.id] === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : `<input type="number" data-k="${f.id}" min="${f.min}" max="${f.max}" step="${f.step}" value="${c[f.id]}">`}</label>`).join('')}</form><div><table class="res"></table><p class="fine">[E] estimate, [DS] datasheet. Wire resistance from standard copper tables, not checked in this session.</p></div></div>`;
  const draw = () => { $('table.res', el).innerHTML = L.calc.show(c).map(([k, v, lab]) => `<tr><td>${esc(k)}</td><td class="n">${esc(v)}<span class="lab">${esc(lab)}</span></td></tr>`).join(''); };
  $$('[data-k]', el).forEach(i => i.oninput = () => { c[i.dataset.k] = +i.value; draw(); commitPlayer(); liveEvaluate(); });
  draw();
}
function renderExport() {
  const el = $('#export');
  el.innerHTML = `<div class="export"><h2>Take it to the bench</h2>
    <p>Three things leave the game: your sketches (each in its own folder, ready for the Arduino IDE), a build sheet (parts, every wire, every joint, and what is still unverified), and a report of the readings you wrote on the checkpoint cards.</p>
    <div class="row"><button class="primary" id="dlzip">Download sketches (.zip)</button><button id="dlsheet">Download build sheet (.md)</button><button id="copyrep">Copy the report</button></div>
    <p class="fine" id="exmsg"></p><h3>Report for the Project chat</h3><pre id="report"></pre></div>`;
  $('#report').textContent = buildReport();
  $('#dlzip').onclick = async () => { const ok = await saveFile('night-shift-sketches.zip', makeZip(collectSketches())); if (ok) exported(); };
  $('#dlsheet').onclick = async () => { const ok = await saveFile('night-shift-build-sheet.md', buildSheet()); if (ok) exported(); };
  $('#copyrep').onclick = async () => { try { await navigator.clipboard.writeText(buildReport()); toast('Report copied. Paste it into a Project chat and say "wrap up".'); exported(); } catch (e) { toast('Copy was blocked here: select the text below and copy it.'); } };
}
function exported() { S.player.props.exported = true; commitPlayer(); liveEvaluate(); }
async function saveFile(name, data) {
  try { const d = S.downloads || (S.downloads = G.claude && G.claude.use ? await G.claude.use('downloads') : null); if (!d) { toast('Downloads are not available in this view: open the artifact in a browser on your PC.'); return false; } await d.save({ filename: name, data }); toast('Saved ' + name); return true; }
  catch (e) { toast(e && e.code === 'declined' ? 'Download cancelled.' : 'Could not save: ' + (e && (e.code || e.message) || e)); return false; }
}
function collectSketches() {
  const files = [];
  levelOrder().forEach((L, n) => {
    for (const sk of L.sketches || []) {
      const sl = S.save.levels[L.id], p = sl ? playerFromSlot(L, sl) : Game.freshPlayer(L);
      const dir = `${String(n + 1).padStart(2, '0')}-${L.id}/${sk.name}/`;
      for (const [f, txt] of Object.entries(p.files[sk.id])) files.push({ name: dir + (f === sk.main ? sk.name + '.ino' : f), data: txt });
    }
  });
  const night = S.save.levels['c8-night'];
  const fin = night && night.done ? playerFromSlot(Game.level('c8-night'), night) : null;
  const node = fin ? fin.files.node['SmartPost_Node.ino'] : Game.REF_NODE, hub = fin ? fin.files.hub['SmartPost_Hub.ino'] : Game.REF_HUB;
  files.push({ name: 'SmartPost/SmartPost_Node/SmartPost_Node.ino', data: node }, { name: 'SmartPost/SmartPost_Node/SmartPostProtocol.h', data: Game.PROTOCOL_H },
    { name: 'SmartPost/SmartPost_Hub/SmartPost_Hub.ino', data: hub }, { name: 'SmartPost/SmartPost_Hub/SmartPostProtocol.h', data: Game.PROTOCOL_H },
    { name: 'README.txt', data: `Night Shift — sketches exported ${today()}\n\nEach folder is one Arduino sketch: open the .ino in Arduino IDE 2 with esp32 core 3.3.8.\nSmartPost/ holds the full node and hub firmware ${fin ? 'as you fixed it in chapter 8' : '(the course reference: you had not finished chapter 8)'}.\nAll of it is UNTESTED on hardware: it ran only in the game's simulator. Set UPLOAD_URL, APN and BAT_CAL before using the hub firmware.\nNumbers in the game are [DS] datasheet or [E] estimates; your bench readings become [M] only once recorded in PROJECT-STATE.md.\n` });
  return files;
}
function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const u16 = n => [n & 255, (n >> 8) & 255], u32 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = SP.crc32(data);
    const head = [0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)];
    parts.push(new Uint8Array(head), name, data);
    central.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), name);
    off += head.length + name.length + data.length;
  }
  const csize = central.reduce((a, b) => a + b.length, 0);
  const end = new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(csize), ...u32(off), 0, 0]);
  return new Blob(parts.concat(central, [end]), { type: 'application/zip' });
}
function buildSheet() {
  const P = new Map(Game.POST_PARTS.map(p => [p.id, p]));
  const nice = id => { const [p, pin] = id.split('.'); return `${(P.get(p) || {}).label || p} ${pin}`; };
  const solder = (Game.level('c4-solder').solder || {}).joints || [];
  return `# Night Shift — build sheet for one camera corner and the hub (${today()})

Everything here is the PROPOSED design of PROJECT-STATE.md §5 (📐): not built, not tested. Check each line against that file before you build.

## Parts for one corner
${Game.POST_PARTS.filter(p => p.type !== 'lilygo').map(p => `- ${p.label}${p.type === 'resistor' ? '' : ' (' + SP.PARTS[p.type].name + ')'}`).join('\n')}
- 1 nF capacitor on the TPS22918's CT pin (§5; not drawn in the game)

## Every connection
${Game.POST_WIRES.map(w => `- ${nice(w.a)} → ${nice(w.b)}`).join('\n')}

Wire: 20 AWG for the riser's battery plus (fused) and ground, 26 AWG for WAKE and the tamper loop (layout, [E]). All grounds return to LILYGO GND, never to the cell's minus tab (S-01).

## Solder joints on the node
${solder.map(j => `- ${j.board === 'xiao' ? 'XIAO' : 'HC-SR501'} ${j.pad}${j.side === 'back' ? ' (underside)' : ''}: ${j.wire}, ${j.awg} AWG → ${j.to}`).join('\n')}

## Arduino IDE settings
- XIAO: Board XIAO_ESP32S3, Port COM3, PSRAM: OPI PSRAM (for the camera), USB CDC On Boot: Enabled.
- LILYGO: Board ESP32 Wrover Module, Port COM4, upload speed 115200, flash 40 MHz QIO, partition "Default 4MB with spiffs". DIP 1–2 up, 3–4 down.

## Not verified — check on your own boards first
- XIAO edge pin order as drawn: read the silkscreen. BAT− is the pad nearer the USB socket [DS, Seeed].
- HC-SR501 pin order: labels are under the lens cap.
- BAT54C pinout (A1, A2, K): read its datasheet for your exact package before soldering.
- PWRKEY polarity through the LILYGO's transistor (LILYGO example): K-01.
- GPIO39 on a header of your LILYGO: Q2, K-03.
- GPIO35 divider ratio: calibrate BAT_CAL (I-07).

## Warnings
- Polarity first: check VCC/GND at every new part with the multimeter and power it the first time through a current-limited supply (lesson 1).
- Never plug USB into a XIAO wired to the riser: the switch does not block reverse current (S-07).
- No lithium charging outdoors until a charger with a proven temperature window is fitted (§7).
`;
}
function buildReport() {
  let lines = [`Night Shift — readings from my bench (report made ${today()})`, ''];
  let n = 0;
  for (const L of levelOrder()) {
    const sl = S.save.levels[L.id]; if (!sl || !L.real) continue;
    const recs = (L.real.record || []).map(r => [r, sl.records[r.id]]).filter(([, v]) => v && v.value);
    if (!recs.length && !sl.done) continue;
    lines.push(`${L.title} — ${L.real.item}`);
    for (const [r, v] of recs) { lines.push(`- ${r.label}: ${v.value}${r.unit ? ' ' + r.unit : ''} (taken ${v.date || 'date not recorded'})`); n++; }
    if (!recs.length) lines.push('- game level finished; no real reading entered yet');
  }
  if (!n) lines.push('(No readings entered yet: fill in the "Write down" fields on each level\'s bench card as you go.)');
  lines.push('', 'Instrument and conditions for each reading: add them before the wrap-up.', 'Please wrap up: record these readings in PROJECT-STATE.md with their dates.');
  return lines.join('\n');
}

/* ---------------- meter ---------------- */
function staticWorld() {
  const run = Game.buildRun(S.level, S.player, {}, 0, { ignoreUpload: true, ignoreDamage: true });
  run.world.settle();
  return run.world;
}
S.meterRead = (a, b, mode) => {
  const w = S.run ? S.run.run.world : staticWorld();
  if (!w.circuit) return { text: '—' };
  if (w.dirty) w.settle();
  const r = w.circuit.meter(a, b, mode === 'ohm' ? 'ohm' : 'V', mode === 'ohm' ? false : true);
  if (mode === 'ohm') r.text += ' (cell out, USB unplugged)';
  return r;
};

/* ---------------- boot ---------------- */
function boot() {
  try { const raw = localStorage.getItem(SAVE_KEY); if (raw) { const s = JSON.parse(raw); if (s && s.v === 1) S.save = Object.assign(S.save, s, { settings: Object.assign(S.save.settings, s.settings || {}) }); } } catch (e) { /* no storage */ }
  const app = { onBenchChanged: () => { commitPlayer(); if (S.run) { stopRun(); out.line('Wiring changed: upload again to rerun.', 'ev'); } }, onSolderChanged: () => { commitPlayer(); liveEvaluate(); }, meterRead: (a, b, m) => S.meterRead(a, b, m) };
  S.bench = new UI.Bench($('#bench'), app);
  S.field = new UI.Field($('#field'), app);
  S.solder = new UI.Solder($('#solder'), app);
  if (G.CodeMirror) {
    S.cm = G.CodeMirror($('#editor'), { theme: 'night', mode: 'text/x-c++src', lineNumbers: true, matchBrackets: true, autoCloseBrackets: true, styleActiveLine: true, indentUnit: 2, tabSize: 2, indentWithTabs: false,
      extraKeys: { 'Ctrl-Enter': upload, 'Cmd-Enter': upload, 'Shift-Ctrl-Enter': () => compileAll(true), Tab: cm => cm.execCommand('insertSoftTab') } });
    S.cm.on('change', onEdit);
  } else { $('#editor').innerHTML = '<textarea id="plain" class="plain" spellcheck="false"></textarea>'; $('#plain').oninput = onEdit; }
  $('#verify').onclick = () => { commitPlayer(); dockTab = 'output'; renderDock(); compileAll(true); };
  $('#upload').onclick = upload;
  $('#pause').onclick = () => { if (!S.run) return; S.run.paused = !S.run.paused; $('#pause').textContent = S.run.paused ? 'Resume' : 'Pause'; if (!S.run.paused) { S.run.last = performance.now(); requestAnimationFrame(frame); } };
  $('#stop').onclick = () => { stopRun(); setClock('stopped'); };
  $('#speed').onchange = e => { S.save.settings.speed[S.level.id] = e.target.value === 'max' ? 'max' : +e.target.value; persist(); };
  $('#sendbtn').onclick = sendSerial; $('#sendtext').onkeydown = e => { if (e.key === 'Enter') sendSerial(); };
  $('#lineend').value = S.save.settings.lineEnding; $('#lineend').onchange = e => { S.save.settings.lineEnding = e.target.value; persist(); };
  $('#model').onclick = showModel;
  $('#exportprog').onclick = async () => { await saveFile('night-shift-progress.json', JSON.stringify(S.save, null, 1)); };
  $('#importprog').onclick = () => $('#importfile').click();
  $('#importfile').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const s = JSON.parse(await f.text()); if (!s || s.v !== 1 || !s.levels) throw new Error('not a Night Shift progress file'); S.save = s; for (const id of Object.keys(s.levels)) dirtyLevels.add(id); persist(); openLevel(s.current || levelOrder()[0].id); toast('Progress imported.'); } catch (err) { toast('Could not import: ' + err.message); } e.target.value = ''; };
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.target.closest('.CodeMirror')) { e.preventDefault(); upload(); } });
  openLevel(S.save.current || levelOrder()[0].id);
  connectDb();
  setupDesktop();
}
function sendSerial() {
  const inp = $('#sendtext'); if (!S.run || !serialBoard) { toast('Upload first, then type to the running board.'); return; }
  const text = inp.value + S.save.settings.lineEnding;
  S.run.run.world.typeInto(serialBoard, text); inp.value = '';
}
function showModel() {
  const rows = SP.ASSUME.LIST.map(([k, v, u, lab, d, src]) => `<tr><td>${esc(d)}</td><td class="n">${k === 'hubAdcRatio' ? 'hidden' : esc(String(v)) + ' ' + esc(u)}</td><td><span class="lab">${esc(lab)}</span></td><td class="fine">${esc(k === 'hubAdcRatio' ? 'measure it with the meter (I-07)' : src)}</td></tr>`).join('');
  dialog(`<h3>The numbers behind the simulation</h3><p class="fine">[DS] from a datasheet or vendor page (source given), [E] an estimate or a choice made for the game. None is a measurement of your boards: your [M] values live in PROJECT-STATE.md.</p><table><tr><th>What</th><th>Value</th><th>Label</th><th>Source</th></tr>${rows}</table>`);
}
async function setupDesktop() {
  try {
    if (!G.claude || !G.claude.use) return;
    const d = await G.claude.use('desktop'); S.desktop = d;
    if (d && d.app && d.app.dock) { const c = document.createElement('canvas'); c.width = c.height = 256; drawIcon(c); d.app.dock.setIcon(c.toDataURL('image/png')).catch(() => {}); }
    if (d && !d.fs && d.install && (await d.install.state()) === 'available') {
      const b = $('#install'); b.hidden = false;
      b.onclick = () => d.install.request().then(r => { if (r === 'installed') toast('Installing Night Shift as an app.'); }).catch(() => toast('Install is not available here.'));
    }
  } catch (e) { /* no desktop app */ }
}
function drawIcon(c) {
  const g = c.getContext('2d'); g.fillStyle = '#0b130f'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#1d3f7a'; g.beginPath(); g.roundRect(64, 48, 128, 160, 18); g.fill();
  g.fillStyle = '#e9ecef'; g.beginPath(); g.arc(128, 112, 34, 0, 7); g.fill();
  g.fillStyle = '#a985f0'; g.beginPath(); g.arc(186, 66, 26, 0, 7); g.fill(); g.fillStyle = '#0b130f'; g.beginPath(); g.arc(198, 58, 22, 0, 7); g.fill();
  g.fillStyle = '#ff9a3c'; g.beginPath(); g.arc(98, 182, 9, 0, 7); g.fill();
}
G.NightShift = { boot, S, _zip: makeZip, _collect: collectSketches, _sheet: buildSheet, _report: buildReport };
})(typeof globalThis !== 'undefined' ? globalThis : this);
