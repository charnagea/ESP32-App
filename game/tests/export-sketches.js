// Writes every level's solution sketch (and the firmware other boards run) into folders
// the Arduino toolchain can compile, plus a list of FQBNs. CI compiles them with arduino-cli,
// so code that passes in the game is checked against the real esp32 core 3.3.8 too.
const fs = require('fs'), path = require('path');
const SP = require('./load.js'), Game = SP.Game;
const out = process.argv[2] || 'build/sketches';
const FQBN = { xiao: 'esp32:esp32:XIAO_ESP32S3:PSRAM=opi', lilygo: 'esp32:esp32:esp32wrover' };
const list = [];
function write(dir, name, main, files, board) {
  const d = path.join(out, dir, name);
  fs.mkdirSync(d, { recursive: true });
  for (const [f, txt] of Object.entries(files)) fs.writeFileSync(path.join(d, f === main ? name + '.ino' : f), txt);
  list.push(`${FQBN[board]} ${d}`);
}
for (const L of Game.levels) {
  const p = Game.solutionPlayer(L);
  for (const sk of L.sketches || []) write(L.id, sk.name, sk.main, Object.assign({}, sk.files, p.files[sk.id]), (p.tools[sk.id] || {}).board || sk.board);
  for (const gv of L.given || []) write(L.id, gv.main.replace(/\.ino$/, ''), gv.main, gv.files, gv.board);
}
fs.writeFileSync(path.join(out, 'list.txt'), list.join('\n') + '\n');
console.log(`${list.length} sketches written to ${out}`);
