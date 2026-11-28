// Loads the game engine, simulation and levels into Node for headless tests.
const fs = require('fs'), path = require('path');
const ORDER = ['engine/cpp-front.js', 'engine/cpp-vm.js', 'engine/cpp-sema.js', 'engine/cpp-run.js', 'sim/assumptions.js', 'sim/hal.js', 'sim/board.js', 'sim/circuit.js', 'sim/world.js', 'game/runner.js', 'game/protocol.js'];
const src = p => path.join(__dirname, '..', 'src', p);
for (const f of ORDER) (0, eval)(fs.readFileSync(src(f), 'utf8') + '\n//# sourceURL=' + f);
for (const f of fs.readdirSync(src('game')).filter(f => /^levels-\d+\.js$/.test(f)).sort()) (0, eval)(fs.readFileSync(src('game/' + f), 'utf8') + '\n//# sourceURL=game/' + f);
const SP = globalThis.SP;
SP.sysFor = SP.Game.sys;
SP.boardSpec = (model, extra) => Object.assign(SP.Game.boardSpec(model), extra || {});
SP.compileFor = (model, files, main, extra) => SP.compileSketch(files, main, SP.boardSpec(model, extra), SP.HAL, SP.sysFor());
module.exports = SP;
