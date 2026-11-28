/* Night Shift — chapters 8 and 9: the whole post, then bringing it home. */
(function (G) {
'use strict';
const SP = G.SP, Game = SP.Game, H = Game.H, A = SP.ASSUME;

Game.chapters.push(
  { n: 8, title: 'Night shift', blurb: 'Both firmwares, the whole circuit, a visitor who comes back. Find what is wrong by watching it run.' },
  { n: 9, title: 'Bring it home', blurb: 'Size the riser and its fuse, then take your code, your wiring and your checklist to the real bench.' },
);

const swap = (src, from, to, what) => { if (!src.includes(from)) throw new Error('level 8 bug injection failed: ' + what); return src.replace(from, to); };
const URL_FIX = s => s.replace('http://example.invalid/upload', 'http://hq.night-shift.game/upload');

/* The reference firmware with three bugs put back in. Two of them are real: the
   simulator found them in the course's own first version. */
const NODE_OK = Game.REF_NODE;
const HUB_OK = URL_FIX(Game.REF_HUB);
const NODE_BUGGY = swap(NODE_OK, '#define HELLO_TRIES      3         // §5: 3 tries in about 2 s [E]', '#define HELLO_TRIES      1         // one try is enough: the radio acknowledges it', 'HELLO_TRIES');
let HUB_BUGGY = swap(HUB_OK, `  int p = atBuf.indexOf("+HTTPACTION:");
  finishLine(p, 2000);                               // the status is on the rest of this line
  int method = 0, status = -1, dataLen = 0;
  sscanf(atBuf.c_str() + p, "+HTTPACTION: %d,%d,%d", &method, &status, &dataLen);`, `  waitFor("\\r\\n", 2000);                             // rest of the line
  int method = 0, status = -1, dataLen = 0;
  int p = atBuf.indexOf("+HTTPACTION:");
  String line = (p >= 0) ? atBuf.substring(p) : atBuf;
  sscanf(line.c_str(), "+HTTPACTION: %d,%d,%d", &method, &status, &dataLen);`, 'httpFinish');
HUB_BUGGY = swap(HUB_BUGGY, `  if (countStored(nullptr) > 0) {                 // photos waiting: don't leave them 12 h
    int k = uploadTries > 6 ? 5 : (uploadTries > 0 ? uploadTries - 1 : 0);
    long retry = (long)UPLOAD_RETRY_S << k;      // 5, 10, 20, 40, 80, 160 min
    if (retry < untilHb) untilHb = retry;
  }
`, '', 'retry');

const POST_PARTS = [
  { id: 'hub', type: 'lilygo', board: 'hub', label: 'LILYGO (battery)', x: 30, y: 300 },
  { id: 'f1', type: 'fuse', label: 'F1 2 A', props: { amps: 2 }, x: 300, y: 500 },
  { id: 'r_feed', type: 'resistor', label: '100 Ω', props: { ohms: 100 }, x: 300, y: 70 },
  { id: 'c_feed', type: 'cap', label: '47 µF', props: { polarized: true, uf: 47 }, x: 300, y: 170 },
  { id: 'pir1', type: 'hcsr501', label: 'HC-SR501', x: 40, y: 40 },
  { id: 'sw1', type: 'tps22918', label: 'TPS22918', x: 470, y: 330 },
  { id: 'd1', type: 'bat54c', label: 'BAT54C', x: 470, y: 180 },
  { id: 'r_on', type: 'resistor', label: '470 kΩ', props: { ohms: 470000 }, x: 640, y: 300 },
  { id: 'r_sig', type: 'resistor', label: '10 kΩ', props: { ohms: 10000 }, x: 470, y: 60 },
  { id: 'node1', type: 'xiao', board: 'node1', label: 'XIAO node 1', x: 720, y: 60 },
  { id: 'dw1', type: 'diode', label: 'Schottky', x: 640, y: 440 },
  { id: 'r_wpd', type: 'resistor', label: '100 kΩ', props: { ohms: 100000 }, x: 470, y: 470 },
  { id: 'r_wser', type: 'resistor', label: '10 kΩ', props: { ohms: 10000 }, x: 300, y: 400 },
];
const POST_WIRES = [
  ['hub.VBAT', 'f1.1'], ['f1.2', 'r_feed.1'], ['r_feed.2', 'pir1.VCC'], ['c_feed.+', 'pir1.VCC'], ['c_feed.-', 'hub.GND'],
  ['pir1.GND', 'hub.GND'], ['sw1.GND', 'hub.GND'], ['r_on.2', 'hub.GND'],
  ['f1.2', 'sw1.VIN'], ['sw1.VOUT', 'node1.BAT+'], ['sw1.QOD', 'sw1.VOUT'], ['pir1.OUT', 'd1.A1'], ['node1.D3', 'd1.A2'],
  ['d1.K', 'sw1.ON'], ['r_on.1', 'sw1.ON'], ['pir1.OUT', 'r_sig.1'], ['r_sig.2', 'node1.D0'], ['node1.BAT-', 'hub.GND'],
  ['node1.D4', 'dw1.A'], ['dw1.K', 'r_wpd.1'], ['r_wpd.2', 'hub.GND'], ['dw1.K', 'r_wser.1'], ['r_wser.2', 'hub.IO39'],
].map(([a, b]) => ({ a, b }));
Game.POST_PARTS = POST_PARTS; Game.POST_WIRES = POST_WIRES;

const THIEF = { name: 'The visitor', kind: 'person', path: [[300, 9, -6], [318, 3.5, -1], [380, 2.5, 0.5], [425, 6.5, 4], [440, 12, 8], [870, 12, 8], [885, 7, 4], [898, 3, 1], [930, 3, -1], [950, 9, -6]] };
const FOX = { name: 'A fox', kind: 'animal', heat: 0.5, path: [[600, 8, -5], [615, 4, 0], [630, 8, 5]] };
const ev1 = u => u.query && /^00001_/.test(u.query.file || '');

Game.levels.push({
  id: 'c8-night', chapter: 8, title: 'Debug the night shift',
  story: 'Here is the whole post: your node and hub firmware from the course, one camera corner, the WAKE line and a modem with a SIM. A visitor comes at about 5 minutes, hangs around, leaves, and returns at about 15. Three bugs are hidden in the code. Two are real: the simulator caught them in the course\'s own first version.',
  concepts: [
    { term: 'Debugging by observation', html: 'Run it, read both serial logs (grey lines are what the board printed with no USB attached — on the real post you would not see them), look at the timeline, form one guess, change one thing, run again.' },
    { term: 'Requirement 3', html: 'The modem must not run while a camera is capturing: 2 A [DS] plus camera peaks would approach the protection\'s 3 A trip [DS]. The hub pauses uploads when WAKE rises.' },
    { term: 'Retry with back-off', html: 'When uploads are interrupted or fail, come back soon — but each time a little later (5, 10, 20… minutes), so a dead network cannot drain the battery.' },
  ],
  task: 'Upload both sketches (node: XIAO on COM3; hub: Wrover on COM4) and watch the night. Find and fix the three bugs. The game\'s targets: the first visit is photographed, its photos reach the server within 10 minutes of being taken (the game\'s own target — how fast is still your decision, Q15), no photo is sent twice, the modem never overlaps a capture, and the hub sends its heartbeat.',
  sketches: [
    { id: 'node', name: 'SmartPost_Node', target: 'node1', board: 'xiao', tools: { psram: true }, main: 'SmartPost_Node.ino', readonly: ['SmartPostProtocol.h'], files: { 'SmartPost_Node.ino': NODE_BUGGY, 'SmartPostProtocol.h': Game.PROTOCOL_H } },
    { id: 'hub', name: 'SmartPost_Hub', target: 'hub', board: 'lilygo', main: 'SmartPost_Hub.ino', readonly: ['SmartPostProtocol.h'], files: { 'SmartPost_Hub.ino': HUB_BUGGY, 'SmartPostProtocol.h': Game.PROTOCOL_H } },
  ],
  bench: { parts: POST_PARTS, wires: POST_WIRES },
  scene: { boards: [{ id: 'hub', model: 'lilygo', label: 'LILYGO hub', power: 'circuit' }, { id: 'node1', model: 'xiao', label: 'XIAO node 1', power: 'circuit', face: 'pir1' }],
    battery: { soc: 0.8, tempC: 10 }, modem: { sim: true, signal: 22 }, loss: 0.02,
    pirs: [{ id: 'pir1', x: 0, y: 0, facing: 0, sens: 0.5, delayS: 5, mode: 'L' }],
    actors: [THIEF, FOX], durationS: 1150, speed: 'max' },
  objectives: [
    { id: 'event1', text: 'The first visit is photographed and stored on the hub', check: R => {
      const stored = R.lines('hub', 0, true).filter(l => /Node 1 done, (\d+) photos stored/.test(l));
      if (stored.length) return true;
      const node = R.lines('node1', 0, true);
      if (node.some(l => /hub did not answer/.test(l))) return 'The node gave up: "hub did not answer". When does the node send HELLO, and when is the hub ready to hear it?';
      return 'No event was stored.';
    } },
    { id: 'prompt', text: 'Photos of the first visit reach the server within 10 minutes of being taken', check: R => {
      const ups = R.world().hq.uploads.filter(u => ev1(u) && u.ok && u.meta);
      if (!ups.length) return 'No photo of the first visit reached the server.';
      const slow = ups.filter(u => u.t - u.meta.t * 1000 > 600e6);
      if (slow.length) return `${slow.length} of them took ${H.fmtS(slow[0].t - slow[0].meta.t * 1000)}. After an interrupted upload, when does the hub plan to come back?`;
      return ups.length >= 6 ? true : `Only ${ups.length} photos of the first visit arrived.`;
    } },
    { id: 'once', text: 'No photo is sent twice', check: R => {
      const names = R.world().hq.uploads.map(u => u.query && u.query.file).filter(Boolean);
      const dup = names.filter((n, i) => names.indexOf(n) !== i);
      if (!dup.length) return true;
      const st = R.lines('hub', 0, true).find(l => /-> HTTP -1/.test(l));
      return `${dup.length} duplicate uploads (e.g. ${dup[0]}).` + (st ? ` The hub logged "${st.trim()}" although the server stored it.` : '');
    } },
    { id: 'req3', text: 'The modem never runs while a camera is capturing', check: R => R.world().telemetry.camOverlaps ? `${R.world().telemetry.camOverlaps} overlaps (requirement 3).` : true },
    { id: 'trip', text: 'The battery protection never trips', check: R => R.world().telemetry.trips ? 'The 3 A protection tripped.' : true },
    { id: 'hb', text: 'The hub\'s heartbeat reaches the server', check: R => R.world().hq.heartbeats.length ? true : 'No heartbeat arrived.' },
  ],
  hints: [
    'Node log first. If it says "hub did not answer", compare when the node sends its HELLOs with when the hub\'s log shows it waking.',
    'Hub log: what status does it print after each upload, and what does the server say it received? Then read httpFinish() line by line, remembering what waitFor() does to atBuf.',
    'After "Camera woke: pausing uploads", how long does the hub sleep? Search goToSleep() — and look for a variable that is counted but never used.',
  ],
  solution: { sketches: { node: { 'SmartPost_Node.ino': NODE_OK }, hub: { 'SmartPost_Hub.ino': HUB_OK } } },
  mistakes: [
    { name: 'HELLO_TRIES left at 1', fails: 'event1', sketches: { node: { 'SmartPost_Node.ino': NODE_BUGGY } } },
    { name: 'httpFinish not fixed', fails: 'once', sketches: { hub: { 'SmartPost_Hub.ino': swap(HUB_OK, '  int p = atBuf.indexOf("+HTTPACTION:");\n  finishLine(p, 2000);                               // the status is on the rest of this line\n  int method = 0, status = -1, dataLen = 0;\n  sscanf(atBuf.c_str() + p, "+HTTPACTION: %d,%d,%d", &method, &status, &dataLen);', '  waitFor("\\r\\n", 2000);\n  int method = 0, status = -1, dataLen = 0;\n  int p = atBuf.indexOf("+HTTPACTION:");\n  String line = (p >= 0) ? atBuf.substring(p) : atBuf;\n  sscanf(line.c_str(), "+HTTPACTION: %d,%d,%d", &method, &status, &dataLen);', 'm2') } } },
    { name: 'no upload retry', fails: 'prompt', sketches: { hub: { 'SmartPost_Hub.ino': swap(HUB_OK, '  if (countStored(nullptr) > 0) {                 // photos waiting: don\'t leave them 12 h\n    int k = uploadTries > 6 ? 5 : (uploadTries > 0 ? uploadTries - 1 : 0);\n    long retry = (long)UPLOAD_RETRY_S << k;      // 5, 10, 20, 40, 80, 160 min\n    if (retry < untilHb) untilHb = retry;\n  }\n', '', 'm3') } } },
  ],
  real: {
    title: 'The first full night', item: 'Next-steps items 13–15 · K-15 (energy of one event)',
    warning: 'Full system: lithium cell, modem bursts near 2 A [DS], a fused riser. Every earlier warning applies — polarity at each part, the fuse in place before the cell goes in, no USB into a node on the riser (S-07).',
    tools: ['One complete corner and the hub, as wired here', 'A SIM and your server (Q11, UPLOAD_URL)', 'Multimeter; a current logger if you have one (Q6)'],
    actions: [
      'Flash both boards with the fixed code (DEBUG_SERIAL 1 on the bench).',
      'Wait out the 90 s quiet period, walk past, stay a minute, leave, come back after ten.',
      'Check the server: every photo once, the first batch within minutes.',
      'Write down each phase\'s duration from the logs: they feed the event energy (K-15).',
    ],
    expect: [{ what: 'One-camera event', value: '12–24 mAh, plan on 18', label: 'E', source: 'PROJECT-STATE §6' }],
    record: [{ id: 'night_ok', label: 'All photos once, first batch on time (yes/no)' }, { id: 'event_s', label: 'Event length, node power on to off', unit: 's' }],
  },
});

/* ------------------------------------------------------------------ 8.2 winter week */
const VISITORS = (() => { const r = SP.rng(99), out = []; for (let d = 0; d < 7; d++) { const t = d * 86400 + 3600 * (6 + r() * 14); out.push({ name: 'Visitor ' + (d + 1), kind: 'person', path: [[t, 9, -6], [t + 15, 3.5, -1], [t + 50, 3, 1], [t + 70, 9, 6]] }); } return out; })();
Game.levels.push({
  id: 'c8-winter', chapter: 8, title: 'A week of December fog',
  story: 'Seven dark days, −10 °C, the cell at 45 % (§6 says: design for the worst case first). One real visitor a day — and leaves, wind and birds fire the PIR far more often [E]. Every false alarm that the hub lets through spends one of the day\'s events. D-05: "I want to avoid false flags or detections."',
  concepts: [
    { term: 'Governor', html: 'The hub\'s rule for how many events a day it allows, scaled by its battery reading: <code>cap = CAP_EVENTS_FULL × state of charge</code>. Once the cap is used, every later trigger — real or not — is refused (§5).' },
    { term: 'False triggers', html: 'In this game, the rate of false PIR pulses grows with sensitivity [E, the game\'s model]. Real rates are unknown until the post stands in the vineyard (next-steps item 15).' },
    { term: 'Why calibration matters', html: 'The governor and the floors all read GPIO35. A reading 3 % low makes the hub think the cell is emptier than it is: a smaller cap, and no LTE below the 3.6 V floor (I-07).' },
  ],
  task: 'Fast-forward a week (it takes about half a minute). Keep heartbeats coming to the end of day 7 and get photos of at least 5 of the 7 visitors to the server. Your levers: the PIR\'s sensitivity (Bench), <code>BAT_CAL</code> from your chapter 5 measurement, and the governor (<code>CAP_EVENTS_FULL</code>, photos per event in <code>decideBudget()</code>).',
  sketches: [
    { id: 'node', name: 'SmartPost_Node', target: 'node1', board: 'xiao', tools: { psram: true }, main: 'SmartPost_Node.ino', readonly: ['SmartPostProtocol.h'], files: { 'SmartPost_Node.ino': NODE_OK, 'SmartPostProtocol.h': Game.PROTOCOL_H } },
    { id: 'hub', name: 'SmartPost_Hub', target: 'hub', board: 'lilygo', main: 'SmartPost_Hub.ino', readonly: ['SmartPostProtocol.h'], files: { 'SmartPost_Hub.ino': HUB_OK, 'SmartPostProtocol.h': Game.PROTOCOL_H } },
  ],
  bench: { parts: POST_PARTS, wires: POST_WIRES, adjustable: ['pir1'] },
  scene: { boards: [{ id: 'hub', model: 'lilygo', label: 'LILYGO hub', power: 'circuit' }, { id: 'node1', model: 'xiao', label: 'XIAO node 1', power: 'circuit', face: 'pir1' }],
    battery: { soc: 0.45, tempC: -10 }, modem: { sim: true, signal: 20 }, loss: 0.02, falseRatePerHour: 0.3,
    pirs: [{ id: 'pir1', x: 0, y: 0, facing: 0, sens: 0.8, delayS: 5, mode: 'L' }],
    actors: VISITORS, durationS: 7 * 86400, speed: 'max' },
  objectives: [
    { id: 'visitors', text: 'Photos of at least 5 of the 7 visitors reach the server', check: R => {
      const seen = new Set(); for (const u of R.world().hq.uploads) if (u.ok && u.meta) for (const a of u.meta.actors) if (/Visitor/.test(a.name)) seen.add(a.name);
      if (seen.size >= 5) return true;
      const pul = R.world().telemetry.pirPulses, fal = pul.filter(x => x.why !== 'motion').length;
      return `${seen.size} of 7. The PIR fired ${pul.length} times, ${fal} of them false [E]: each one the hub allows spends one of the day's events.`;
    } },
    { id: 'alive', text: 'Heartbeats keep arriving to the end of day 7', check: R => {
      const hb = R.world().hq.heartbeats; const last = hb.length ? Math.max(...hb.map(h => h.t)) : 0;
      return last >= 6.4 * 86400e6 ? true : `The last heartbeat came on day ${(last / 86400e6 + 1).toFixed(1)}. Did the hub's battery reading fall below FLOOR_LTE_MV? Is it calibrated (I-07)?`;
    } },
    { id: 'floor', text: 'The cell never drops below 3.45 V', check: R => R.world().telemetry.lowV >= 3.45 ? true : `Lowest ${R.world().telemetry.lowV.toFixed(2)} V.` },
  ],
  hints: [
    'Look at the hub\'s "Battery … mV" lines and compare with the true cell voltage (Bench → meter on VBAT). Chapter 5\'s BAT_CAL belongs here.',
    'Turn the PIR\'s sensitivity down as far as still reaches a visitor at 3–3.5 m.',
    'Fewer photos per event (decideBudget) saves energy if the cap is the limit; a higher CAP_EVENTS_FULL spends it.',
  ],
  solution: { props: { pir1: { sens: 0.2 } }, sketches: { hub: { 'SmartPost_Hub.ino': HUB_OK.replace('#define BAT_CAL            1.000f', '#define BAT_CAL            ' + (A.hubAdcRatio / 2).toFixed(3) + 'f') } } },
  mistakes: [{ name: 'as shipped', fails: 'visitors', props: { pir1: { sens: 0.8 } }, sketches: { hub: { 'SmartPost_Hub.ino': HUB_OK } } }],
  real: {
    title: 'Recompute the cap', item: '§6 governor cap (K-16) · harvest unknown until the strips are measured (H-02, next-steps item 9)',
    tools: ['Your measured event energy (K-15) and standby (items 5–7)', 'The §6 formula'],
    actions: ['Once one full event has been measured, recompute: reserve limit = (usable capacity − 7 × daily standby and heartbeats) ÷ (7 × event energy).', 'Bring the numbers to a Project chat: the cap in SmartPost_Hub.ino is the old one-panel figure, not a design basis (H-02).'],
    expect: [{ what: 'Reserve limit, §6 inputs', value: '8.9 events/day', label: 'E', source: 'PROJECT-STATE §6' }],
    record: [{ id: 'event_mah', label: 'Measured energy of one event', unit: 'mAh' }],
  },
});

/* ------------------------------------------------------------------ 9.1 riser (calculation) */
const OHM_PER_M = { 20: 0.0333, 22: 0.053, 26: 0.134 };   // [E] copper, standard tables (unverified here)
const PEAK4 = 4 * A.xiao.cameraPeakMa / 1000;               // [DS] 4 × 0.366 A
Game.riser = c => {
  const r = OHM_PER_M[c.awg] * 1.5 * 2;                       // there and back, 1.5 m (L-1)
  const drop = PEAK4 * r;
  const sag = PEAK4 * A.battery.rIntOhm;
  const atNode = c.floorMv / 1000 - sag - drop;
  return { r, drop, sag, atNode };
};
Game.levels.push({
  id: 'c9-riser', chapter: 9, title: 'Size the riser', kind: 'calc',
  story: 'About 1.5 m of wire runs from the hub at the bottom to the cameras at the top (L-1). Every volt it loses comes off the XIAO\'s margin at low battery (K-21). And a short anywhere above the hub must not take the hub down with it (L-8).',
  concepts: [
    { term: 'Voltage drop', html: 'Wire has resistance: drop = current × resistance. The current goes up the plus wire and back down the ground wire, so count both: 2 × 1.5 m.' },
    { term: 'Internal resistance', html: 'The cell sags under load too: about 0.12 Ω [E] × the current. Cold makes it worse.' },
    { term: 'Brownout', html: 'Below about 3.2 V at its battery pad [E], a XIAO capturing may reset. The hub must refuse camera events below a <b>node floor</b> (S-02, K-21).' },
    { term: 'Fuse versus protection', html: 'The cell\'s protection trips at 3 A [DS] and cuts <i>everything</i>, hub included. F1 on the riser should blow first on a short above it, and never on the four cameras\' normal peak of 1.46 A [DS].' },
  ],
  task: 'Choose the riser\'s power wire gauge, the fuse rating, and the lowest battery voltage at which the hub still allows a camera event (the node floor). With four cameras at their capture peak at once, the XIAO must keep at least 3.2 V [E].',
  calc: {
    fields: [
      { id: 'awg', label: 'Riser power and ground wire', type: 'select', options: [[20, '20 AWG'], [22, '22 AWG'], [26, '26 AWG']], value: 26 },
      { id: 'fuse', label: 'Fuse F1', type: 'select', options: [[1, '1 A'], [2, '2 A'], [3, '3 A'], [5, '5 A']], value: 5 },
      { id: 'floorMv', label: 'Node floor (battery, mV)', type: 'number', min: 3300, max: 4000, step: 10, value: 3400 },
    ],
    show: c => { const x = Game.riser(c); return [
      ['Four cameras at peak', PEAK4.toFixed(2) + ' A', 'DS'], ['Riser resistance, there and back', (x.r * 1000).toFixed(0) + ' mΩ', 'E'],
      ['Riser drop', x.drop.toFixed(3) + ' V', 'E'], ['Cell sag (0.12 Ω)', x.sag.toFixed(3) + ' V', 'E'], ['At the XIAO, at the floor', x.atNode.toFixed(2) + ' V', 'E']]; },
  },
  objectives: [
    { id: 'gauge', text: 'The riser loses no more than 0.16 V at the four-camera peak', check: R => { const c = R.player.props.calc || {}; const x = Game.riser(c); return x.drop <= 0.16 ? true : `${x.drop.toFixed(2)} V lost in the riser with ${c.awg} AWG. Thicker wire: a smaller AWG number.`; } },
    { id: 'fuse', text: 'F1 survives the normal peak and blows before the 3 A protection', check: R => { const f = +(R.player.props.calc || {}).fuse; if (!f) return 'Pick a fuse.'; if (f < PEAK4 * 1.25) return `A ${f} A fuse sits too close to the 1.46 A peak [DS]: it would age and blow in normal use.`; if (f >= 3) return `A ${f} A fuse lets a short reach the 3 A trip [DS] first, and the hub goes dark with the cameras (L-8).`; return true; } },
    { id: 'floor', text: 'At the node floor, the XIAO keeps 3.2 V during the peak', check: R => { const c = R.player.props.calc || {}; const x = Game.riser(c); return x.atNode >= A.xiaoMinV ? true : `Only ${x.atNode.toFixed(2)} V at the XIAO: raise the floor (or thicken the wire).`; } },
  ],
  hints: ['20 AWG: about 33 mΩ per metre [E]; 3 m of it is 0.1 Ω; × 1.46 A ≈ 0.15 V.', 'Floor ≥ 3.2 V + cell sag + riser drop.'],
  solution: { props: { calc: { awg: 20, fuse: 2, floorMv: 3550 } } },
  mistakes: [{ name: '26 AWG riser', fails: 'gauge', props: { calc: { awg: 26, fuse: 2, floorMv: 3550 } } }, { name: '3 A fuse', fails: 'fuse', props: { calc: { awg: 20, fuse: 3, floorMv: 3550 } } }, { name: 'floor at 3.4 V', fails: 'floor', props: { calc: { awg: 20, fuse: 2, floorMv: 3400 } } }],
  real: {
    title: 'Measure the drop', item: 'Next-steps item 11 (3V3 rail at 3.4–3.6 V through 1.5 m of riser) · K-21, L-1, S-08',
    tools: ['1.5 m of 20 AWG, red and black', 'Fuse holder with a 2 A fuse [E]', 'Multimeter'],
    actions: ['Run the one-corner test through the full riser length.', 'During a capture, measure BAT+ to GND at the XIAO end and VBAT to GND at the hub end: the difference is the riser drop.', 'Repeat with the cell near 3.5 V if you can, and watch for resets (K-21).'],
    expect: [{ what: 'Riser drop, one camera, 20 AWG', value: 'about 0.04 V', label: 'E', source: 'L-1' }],
    record: [{ id: 'riser_drop', label: 'Riser drop during capture', unit: 'V' }, { id: 'reset_v', label: 'Lowest battery voltage without a reset', unit: 'V' }],
  },
});

/* ------------------------------------------------------------------ 9.2 bring it home */
Game.levels.push({
  id: 'c9-home', chapter: 9, title: 'Bring it home', kind: 'export',
  story: 'Everything you did here was against a model of your hardware. The model\'s numbers are marked [E] or [DS] for a reason: the real board decides. Take your code, the wiring list and the checklist to the bench — and bring the readings back to the Project, so PROJECT-STATE.md gets its [M] values.',
  concepts: [
    { term: 'What the game cannot tell you', html: 'Real currents, the real divider ratio, the PIR\'s real pulse length, ESP-NOW losses in the steel post, the modem\'s real timings. Each checkpoint card lists what to measure.' },
    { term: 'Sketch folders', html: 'The Arduino IDE wants each sketch in a folder of the same name: <code>SmartPost_Node/SmartPost_Node.ino</code>, with <code>SmartPostProtocol.h</code> beside it. The download keeps that layout.' },
  ],
  task: 'Download your firmware (the two sketches as you fixed them in chapter 8) and the build sheet, and copy the report of your recorded readings into the Project chat for a wrap-up.',
  objectives: [{ id: 'export', text: 'Firmware and build sheet downloaded, or the report copied', check: R => (R.player.props.exported ? true : 'Use one of the buttons below.') }],
  hints: ['The report lists only the readings you entered on the checkpoint cards. Untested is fine: say so.'],
  solution: { props: { exported: true } },
  real: {
    title: 'Back to the Project', item: 'Wrap-up: your readings become [M] values in PROJECT-STATE.md',
    tools: ['The downloaded files', 'Arduino IDE 2 with esp32 3.3.8'],
    actions: ['Open each sketch folder in the IDE and compile it before uploading anything.', 'Paste the report into a Project chat and say "wrap up".'],
    expect: [],
    record: [],
  },
});
})(typeof globalThis !== 'undefined' ? globalThis : this);
