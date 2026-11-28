// Every level: its solution passes every objective; each listed mistake fails the objective it names.
const SP = require('./load.js');
const Game = SP.Game;
const only = process.argv[2];
let bad = 0;
function mistakePlayer(level, m) {
  const p = Game.solutionPlayer(level);
  for (const [id, files] of Object.entries(m.sketches || {})) p.files[id] = Object.assign({}, m.replaceFiles ? {} : p.files[id], files);
  for (const [id, t] of Object.entries(m.tools || {})) Object.assign(p.tools[id], t);
  if (m.wires) p.wires = m.wires.map(([a, b]) => ({ a, b }));
  if (m.props) for (const [id, pr] of Object.entries(m.props)) p.props[id] = Object.assign({}, p.props[id] || {}, pr);
  return p;
}
function show(r) {
  if (r.compileErrors) return r.compileErrors.map(([id, c]) => id + ': ' + c.errors.map(e => (e.at ? `${e.at.file}:${e.at.line}: ` : '') + e.message).join(' | ')).join('\n');
  if (r.uploadError) return 'upload: ' + r.uploadError;
  return r.results.map(x => `   ${x.pass ? '✓' : '✗'} ${x.id}${x.detail ? ' — ' + x.detail : ''}`).join('\n');
}
for (const level of Game.levels) {
  if (only && !level.id.includes(only)) continue;
  const t0 = Date.now();
  const r = Game.play(level, Game.solutionPlayer(level));
  const ok = r.results.every(x => x.pass);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${level.id} solution (${Date.now() - t0} ms)`);
  if (!ok) { bad++; console.log(show(r)); if (r.runs[0]) console.log(r.runs.map(x => x.boards && Object.values(x.boards).map(b => b.id + ': ' + b.monitor.slice(-8).map(l => l.text).join(' / ')).join('\n')).join('\n---\n')); }
  for (const m of level.mistakes || []) {
    const t1 = Date.now();
    const rm = Game.play(level, mistakePlayer(level, m));
    const target = rm.results.find(x => x.id === m.fails);
    const good = target && !target.pass;
    console.log(`  ${good ? 'ok  ' : 'MISS'} mistake "${m.name}" → ${m.fails} ${good ? 'fails: ' + (target.detail || '').slice(0, 110) : 'did not fail'} (${Date.now() - t1} ms)`);
    if (!good) { bad++; console.log(show(rm)); }
  }
}
console.log(bad ? `\n${bad} problem(s)` : '\nall good');
process.exit(bad ? 1 : 0);
