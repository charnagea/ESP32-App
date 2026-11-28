/* Night Shift — level runner. Turns a level, the player's code, Tools settings and bench
   wiring into simulated runs, then grades the objectives. Works in the browser and in Node. */
(function (G) {
'use strict';
const SP = G.SP;
const Game = SP.Game = SP.Game || {};
Game.levels = Game.levels || [];
Game.chapters = Game.chapters || [];

/* MAC addresses: hub and node 1 are your boards [M] (PROJECT-STATE §2). Nodes 2–4 are
   made up for the simulation. */
Game.MACS = {
  hub: [0xE0, 0x8C, 0xFE, 0x75, 0x9F, 0x8C],
  node1: [0x1C, 0xDB, 0xD4, 0x74, 0x3F, 0xF0],
  node2: [0x1C, 0xDB, 0xD4, 0x74, 0x3F, 0xF1],
  node3: [0x1C, 0xDB, 0xD4, 0x74, 0x3F, 0xF2],
  node4: [0x1C, 0xDB, 0xD4, 0x74, 0x3F, 0xF3],
};
Game.PORTS = { node1: 'COM3', hub: 'COM4', node2: 'COM5', node3: 'COM6', node4: 'COM7' };
Game.BOARD_NAMES = { xiao: 'XIAO_ESP32S3', lilygo: 'ESP32 Wrover Module' };
Game.CHIP_NAMES = { xiao: 'ESP32-S3', lilygo: 'ESP32' };

let sysCache = null;
Game.sys = () => sysCache || (sysCache = SP.buildSystem(SP.HAL));
Game.boardSpec = (model, tools) => ({
  model, layout: SP.CHIPS[model].layout, chipName: SP.CHIPS[model].chipName, defines: SP.CHIPS[model].defines,
  psramEnabled: !tools || tools.psram !== false, seed: 42, stmtUs: SP.ASSUME.stmtUs,
});
Game.compile = (model, files, main, tools) => SP.compileSketch(files, main, Game.boardSpec(model, tools), SP.HAL, Game.sys());
Game.level = id => Game.levels.find(l => l.id === id);
/* The XIAO's PSRAM menu starts at Disabled in the IDE, as far as we know: the camera chapter
   makes you check it. The Wrover module has its PSRAM on. */
Game.defaultTools = sk => Object.assign({ board: sk.board, psram: sk.board !== 'xiao', cdc: true, port: Game.PORTS[sk.target] }, sk.tools || {});

/* Everything the player controls, in one object (what the UI saves). */
Game.freshPlayer = level => ({
  files: Object.fromEntries((level.sketches || []).map(sk => [sk.id, Object.assign({}, sk.files)])),
  tools: Object.fromEntries((level.sketches || []).map(sk => [sk.id, Game.defaultTools(sk)])),
  wires: [],
  props: {},
});
Game.solutionPlayer = level => {
  const p = Game.freshPlayer(level);
  const sol = level.solution || {};
  for (const [id, files] of Object.entries(sol.sketches || {})) p.files[id] = Object.assign({}, p.files[id], files);
  for (const [id, t] of Object.entries(sol.tools || {})) Object.assign(p.tools[id], t);
  p.wires = (sol.wires || []).map(([a, b]) => ({ a, b }));
  p.props = JSON.parse(JSON.stringify(sol.props || {}));
  return p;
};

/* ---------- compile every sketch the player edits ---------- */
Game.compileAll = (level, player) => {
  const out = {};
  for (const sk of level.sketches || []) {
    const tools = player.tools[sk.id] || Game.defaultTools(sk);
    const files = Object.assign({}, sk.files, player.files[sk.id] || {});
    out[sk.id] = Game.compile(tools.board, files, sk.main, tools);
  }
  return out;
};

/* Upload problems the real IDE would show (wrong board, wrong port). Returns null or text. */
Game.uploadProblem = (level, sk, tools, scene) => {
  const target = scene.boards.find(b => b.id === sk.target);
  if (!target) return `No board called ${sk.target} in this scene`;
  const onPort = scene.boards.find(b => Game.PORTS[b.id] === tools.port);
  if (!onPort) return `A fatal error occurred: Could not open ${tools.port}, the port doesn't exist (nothing is plugged in there).`;
  if (onPort.noUsb) return `A fatal error occurred: Could not open ${tools.port}, the port doesn't exist. The board is not on a USB data cable.`;
  if (onPort.model !== tools.board) return `A fatal error occurred: This chip is ${Game.CHIP_NAMES[onPort.model]}, not ${Game.CHIP_NAMES[tools.board]}. Wrong --chip argument?\n(The board on ${tools.port} is a ${onPort.model === 'xiao' ? 'XIAO ESP32-S3' : 'LILYGO (ESP32 Wrover)'}: pick it in Tools > Board.)`;
  if (onPort.id !== sk.target) return `Uploaded to ${tools.port}, which is ${onPort.label}. This sketch is meant for ${target.label}: pick its port in Tools > Port.`;
  return null;
};

/* ---------- build one simulated run ---------- */
const clone = o => Array.isArray(o) ? o.map(clone) : (o && typeof o === 'object') ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, clone(v)])) : o;
Game.clone = clone;
Game.makeScene = (level, runIndex) => {
  const base = clone(level.scene);
  const run = (level.runs || [])[runIndex];
  if (run && run.patch) run.patch(base);
  return base;
};

Game.buildRun = (level, player, compiled, runIndex, opts) => {
  opts = opts || {};
  const scene = Game.makeScene(level, runIndex);
  const world = new SP.World({ sys: Game.sys(), seed: (scene.seed || 7) + runIndex * 101, battery: scene.battery === undefined ? null : scene.battery, scenario: { loss: scene.loss !== undefined ? scene.loss : SP.ASSUME.espnowLoss, falseRatePerHour: scene.falseRatePerHour || 0 }, hubSwitchOn: scene.hubSwitchOn !== false });
  const boards = {};
  for (const bs of scene.boards) {
    const b = world.addBoard({ id: bs.id, label: bs.label, model: bs.model, mac: Game.MACS[bs.id] || Game.MACS.node1, port: Game.PORTS[bs.id], usb: bs.power === 'usb', settings: {} });
    b.externalPower = bs.power === 'charger' || bs.power === 'battery';
    b.face = bs.face;
    boards[bs.id] = b;
  }
  if (scene.modem) {
    const m = world.attachModem(boards[scene.modem.hub || 'hub'], scene.modem);
    if (scene.modem.startOn) { m.state = 'on'; m.registered = false; m.onToken = 1; }   // left running by an earlier crash (K-01)
  }
  for (const p of scene.pirs || []) {
    const props = Object.assign({}, p, (player.props || {})[p.id] || {});
    world.addPir(p.id, props);
  }
  for (const a of scene.actors || []) world.addActor(a);
  if (level.bench) {
    const wires = (level.bench.wires || []).map(w => ({ a: w.a, b: w.b, locked: true })).concat((player.wires || []).map(w => ({ a: w.a, b: w.b })));
    const parts = level.bench.parts.map(p => Object.assign({}, p, { props: Object.assign({}, p.props || {}, (player.props || {})[p.id] || {}) }));
    world.setCircuit({ parts, wires });
  }
  const problems = world.circuit ? world.circuit.check() : [];
  const damage = problems.filter(x => x.severity === 'damage');
  /* flash: the player's sketches, then the given firmware */
  const flashed = [];
  for (const sk of level.sketches || []) {
    const c = compiled[sk.id];
    if (!c || !c.ok) continue;
    const tools = player.tools[sk.id] || Game.defaultTools(sk);
    const prob = opts.ignoreUpload ? null : Game.uploadProblem(level, sk, tools, level.scene);   // you upload on the bench, before the run's changes
    if (prob) { flashed.push({ sketch: sk.id, error: prob }); continue; }
    const fresh = Game.compile(tools.board, Object.assign({}, sk.files, player.files[sk.id] || {}), sk.main, tools);
    boards[sk.target].flash(fresh.program, fresh.vm, { psram: tools.psram !== false, cdc: tools.cdc !== false });
    flashed.push({ sketch: sk.id, board: sk.target, warnings: fresh.vm.runtimeWarnings });
  }
  for (const gv of level.given || []) {
    const r = Game.compile(gv.board, gv.files, gv.main, { psram: true });
    if (!r.ok) throw new Error('given firmware for ' + gv.target + ' does not compile: ' + r.errors.map(e => e.message).join('; '));
    boards[gv.target].flash(r.program, r.vm, { psram: true, cdc: true });
  }
  if (scene.solarMa) world.solarMa = typeof scene.solarMa === 'function' ? scene.solarMa : () => scene.solarMa;
  const dur = (scene.durationS || 30) * 1e6;
  /* PIR ticks only while someone is around (a week of 0.5 s ticks would be 1.2 million events) */
  for (const a of scene.actors || []) {
    if (!a.path || !a.path.length) continue;
    const from = Math.max(0, a.path[0][0] - 1), to = Math.min(scene.durationS || 30, a.path[a.path.length - 1][0] + 1);
    world.scheduleTicks(Math.ceil(from / (scene.tickS || 0.5)) * (scene.tickS || 0.5), to, scene.tickS || 0.5);
  }
  if (scene.events) for (const ev of scene.events) if (!ev.testOnly || opts.headless) world.at(ev.t * 1e6, () => Game.sceneEvent(world, boards, ev));
  if (scene.files) for (const [bid, files] of Object.entries(scene.files)) {   // files already in a board's flash
    const b = boards[bid];
    b.fs.formatted = true;
    for (const [path, spec] of Object.entries(files)) {
      const data = spec.jpeg ? world.cameraImage(b, { frame_size: 9, jpeg_quality: 12 }, 5).bytes : new TextEncoder().encode(spec.text || '');
      b.ensureParents(path);
      b.fs.files.set(path, { data });
    }
  }
  if (damage.length && !opts.ignoreDamage) {
    world.circuit.damage = damage;
    return { world, boards, scene, dur, flashed, problems, damage, label: ((level.runs || [])[runIndex] || {}).label || '' };
  }
  world.circuitChanged();
  return { world, boards, scene, dur, flashed, problems, damage: [], label: ((level.runs || [])[runIndex] || {}).label || '' };
};

/* Timed things in a scene: plug or unplug USB, cut the battery, say something on the console. */
Game.sceneEvent = (world, boards, ev) => {
  const b = ev.board ? boards[ev.board] : null;
  switch (ev.do) {
    case 'usb': b.usb = !!ev.on; b.externalPower = false; world.circuitChanged(); world.emit({ t: world.now, board: b.id, kind: 'usb', detail: ev.on ? 'USB plugged in' : 'USB unplugged' }); break;
    case 'power': b.externalPower = !!ev.on; world.circuitChanged(); break;
    case 'type': world.typeInto(b.id, ev.text); break;
    case 'battery': if (world.battery) { world.battery.connected = !!ev.on; world.circuitChanged(); } break;
    case 'note': world.emit({ t: world.now, board: 'scene', kind: 'note', detail: ev.text }); break;
    case 'fn': ev.fn && ev.fn(world, boards); break;
  }
};

/* Run a built run to its end (Node tests and the UI's "skip to the end"). */
Game.finishRun = (run, budgetMs) => {
  if (run.damage.length) return true;
  return run.world.runUntil(run.dur, budgetMs);
};

/* ---------- results helper handed to every objective ---------- */
Game.results = (level, runs, compiled) => {
  const R = {
    level, runs, compiled,
    run: i => runs[i || 0],
    world: i => runs[i || 0].world,
    board: (id, i) => runs[i || 0].boards[id],
    lines: (id, i, all) => (runs[i || 0].boards[id].monitor || []).filter(l => all || !l.hidden).map(l => l.text),
    linesT: (id, i, all) => (runs[i || 0].boards[id].monitor || []).filter(l => all || !l.hidden),
    text: (id, i, all) => R.lines(id, i, all).join('\n'),
    ev: (kind, id, i) => runs[i || 0].world.telemetry.events.filter(e => (!kind || e.kind === kind) && (!id || e.board === id)),
    pin: (id, gpio, i) => runs[i || 0].world.telemetry.pins.filter(p => p.board === id && p.pin === gpio),
    boots: (id, i) => R.ev('boot', id, i),
    crashes: (id, i) => runs[i || 0].boards[id].crashes,
    warnings: id => { const c = compiled[id]; return c && c.vm ? c.vm.runtimeWarnings : []; },
    src: id => Object.values(R.player.files[id] || {}).join('\n'),
  };
  return R;
};

Game.evaluate = (level, player, compiled, runs) => {
  const R = Game.results(level, runs, compiled);
  R.player = player;
  const out = [];
  for (const ob of level.objectives) {
    let res;
    try { res = ob.check(R); } catch (e) { res = 'Check failed: ' + (e && e.message || e); }
    out.push({ id: ob.id, text: ob.text, pass: res === true, detail: res === true ? '' : (typeof res === 'string' ? res : '') });
  }
  return out;
};

/* Headless: compile, run every run to the end, grade. Used by tests and by "skip". */
Game.play = (level, player, opts) => {
  opts = opts || {};
  if (!level.scene) return { compiled: {}, runs: [], results: Game.evaluate(level, player, {}, []) };   // solder / calculation levels
  const compiled = Game.compileAll(level, player);
  const errors = Object.entries(compiled).filter(([, c]) => !c.ok);
  if (errors.length) return { compiled, compileErrors: errors, runs: [], results: level.objectives.map(o => ({ id: o.id, text: o.text, pass: false, detail: 'does not compile' })) };
  const runs = [];
  const n = Math.max(1, (level.runs || []).length);
  for (let i = 0; i < n; i++) {
    const run = Game.buildRun(level, player, compiled, i, Object.assign({ headless: true }, opts));
    const uploadErr = run.flashed.find(f => f.error);
    if (uploadErr) return { compiled, uploadError: uploadErr.error, runs, results: level.objectives.map(o => ({ id: o.id, text: o.text, pass: false, detail: 'upload failed' })) };
    Game.finishRun(run);
    runs.push(run);
  }
  return { compiled, runs, results: Game.evaluate(level, player, compiled, runs) };
};

/* ---------- small helpers for objectives ---------- */
Game.H = {
  /* periods between level changes of one pin */
  toggles: (R, id, gpio, i) => R.pin(id, gpio, i).reduce((acc, p) => { if (!acc.length || acc[acc.length - 1].level !== p.level) acc.push(p); return acc; }, []),
  /* times a board was powered: [{on, off}] */
  powerSpans: (R, id, i) => {
    const ev = R.ev(null, id, i).filter(e => e.kind === 'boot' && !/deep-sleep wake|upload|ESP.restart|panic/.test(e.detail) || e.kind === 'power-off');
    const spans = []; let cur = null;
    for (const e of ev) { if (e.kind === 'boot') { if (!cur) cur = { on: e.t, off: null }; } else if (cur) { cur.off = e.t; spans.push(cur); cur = null; } }
    if (cur) spans.push(cur);
    return spans;
  },
  fmtS: us => (us / 1e6).toFixed(us < 10e6 ? 2 : 1) + ' s',
  has: (src, re) => re.test(src.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')),
};
})(typeof globalThis !== 'undefined' ? globalThis : this);
