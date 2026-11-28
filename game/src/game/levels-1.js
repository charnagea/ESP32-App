/* Night Shift — chapters 1 and 2: first light on the XIAO, and the PIR. */
(function (G) {
'use strict';
const SP = G.SP, Game = SP.Game, H = Game.H;

Game.chapters.push(
  { n: 1, title: 'First light', blurb: 'Your camera node\'s brain, on the bench: an LED, then words on the serial monitor.' },
  { n: 2, title: 'The watcher', blurb: 'Wire the HC-SR501, tune out false alarms, and let the board sleep until something moves.' },
);

const XIAO_USB = { id: 'node1', model: 'xiao', label: 'XIAO node 1', power: 'usb' };

/* ------------------------------------------------------------------ 1.1 */
Game.levels.push({
  id: 'c1-blink', chapter: 1, title: 'Blink, the right pin',
  story: 'Night one. The post is still a box of parts on your desk. Before any camera or radio, prove you can make the XIAO do one thing on purpose: flash its little user LED.',
  concepts: [
    { term: 'setup() and loop()', html: 'Every Arduino sketch has both. <code>setup()</code> runs once after power-on or reset; <code>loop()</code> then runs again and again, forever.' },
    { term: 'GPIO', html: '"General-purpose input/output": a chip pin your code can switch (output) or read (input). Pins have a <b>GPIO number</b> (what the code uses) and a <b>board label</b> printed on the board. On the XIAO they differ: label D0 is GPIO1 (lesson 3).' },
    { term: 'Active-low', html: 'The XIAO\'s user LED is wired so that it lights when its pin is <b>LOW</b> (0 V) and goes dark when the pin is HIGH. Writing HIGH to "turn it on" does the opposite.' },
    { term: '#define', html: 'Gives a name to a value before the code compiles: <code>#define LED_PIN 21</code>. Use names, not bare numbers, so a wrong pin is fixed in one place.' },
  ],
  task: 'Flash the user LED (GPIO21) <b>on for 200 ms, then off for 800 ms</b>, forever. Your own test found that <code>LED_BUILTIN</code> did not map correctly, so use the GPIO number. Then press <b>Upload</b>.',
  sketches: [{ id: 'main', name: 'Blink', target: 'node1', board: 'xiao', main: 'Blink.ino', files: { 'Blink.ino':
`// Blink — the XIAO ESP32-S3's user LED
// Tools: Board XIAO_ESP32S3 · Port COM3

#define LED_PIN 21   // user LED, lit when LOW

void setup() {
  // make LED_PIN an output
}

void loop() {
  // LED on for 200 ms, then off for 800 ms
}
` } }],
  scene: { boards: [XIAO_USB], durationS: 8 },
  objectives: [
    { id: 'pin', text: 'GPIO21 switches on and off', check: R => {
      const t = H.toggles(R, 'node1', 21);
      if (t.length >= 6) return true;
      const other = R.world().telemetry.pins.filter(p => p.board === 'node1' && p.pin !== 21);
      if (other.length) return `GPIO${other[0].pin} toggled, but the LED is on GPIO21.`;
      return 'GPIO21 never changed. Did you call pinMode(LED_PIN, OUTPUT) and digitalWrite() in loop()?';
    } },
    { id: 'timing', text: 'On (LOW) for 200 ms, off (HIGH) for 800 ms', check: R => {
      const t = H.toggles(R, 'node1', 21).filter(p => p.t > 1e6);
      if (t.length < 4) return 'Not enough blinks to time.';
      const lows = [], highs = [];
      for (let i = 1; i < t.length; i++) (t[i - 1].level === 0 ? lows : highs).push(t[i].t - t[i - 1].t);
      const avg = a => a.reduce((x, y) => x + y, 0) / a.length / 1000;
      const lo = avg(lows), hi = avg(highs);
      if (Math.abs(lo - 200) <= 30 && Math.abs(hi - 800) <= 60) return true;
      if (Math.abs(lo - 800) <= 60 && Math.abs(hi - 200) <= 30) return `The LED is lit for ${hi.toFixed(0)} ms… no: it is LOW (lit) for ${lo.toFixed(0)} ms. The LED is active-low: LOW turns it ON.`;
      return `LOW (lit) for ${lo.toFixed(0)} ms and HIGH (dark) for ${hi.toFixed(0)} ms. Aim for 200 and 800.`;
    } },
  ],
  hints: [
    '<code>pinMode(LED_PIN, OUTPUT);</code> goes in setup().',
    'In loop(): <code>digitalWrite(LED_PIN, LOW); delay(200);</code> lights it; HIGH and 800 ms darken it.',
  ],
  solution: { sketches: { main: { 'Blink.ino':
`#define LED_PIN 21   // user LED, lit when LOW

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, LOW);    // on
  delay(200);
  digitalWrite(LED_PIN, HIGH);   // off
  delay(800);
}
` } } },
  mistakes: [
    { name: 'HIGH means on', fails: 'timing', sketches: { main: { 'Blink.ino': 'void setup(){pinMode(21,OUTPUT);}\nvoid loop(){digitalWrite(21,HIGH);delay(200);digitalWrite(21,LOW);delay(800);}' } } },
    { name: 'wrong pin', fails: 'pin', sketches: { main: { 'Blink.ino': 'void setup(){pinMode(2,OUTPUT);}\nvoid loop(){digitalWrite(2,LOW);delay(200);digitalWrite(2,HIGH);delay(800);}' } } },
    { name: 'no pinMode', fails: 'pin', sketches: { main: { 'Blink.ino': 'void setup(){}\nvoid loop(){digitalWrite(21,LOW);delay(200);digitalWrite(21,HIGH);delay(800);}' } } },
  ],
  real: {
    title: 'Blink your own XIAO', item: 'Status: XIAO blink test ✅ — re-run it with this exact sketch',
    tools: ['XIAO ESP32-S3 Sense', 'A USB data cable (the Samsung phone cable is confirmed as one)'],
    actions: [
      'Arduino IDE 2, board package esp32 3.3.8. Tools > Board: XIAO_ESP32S3. Tools > Port: COM3.',
      'Paste your sketch and press Upload.',
      'If the upload fails because a deep-sleep sketch is on the board: hold BOOT while you plug the USB cable in, release, then upload (lesson 19).',
    ],
    expect: [{ what: 'User LED', value: 'short flash, long dark, about once a second', label: 'game', source: 'your sketch' }],
    record: [{ id: 'blink_ok', label: 'LED flashes 200 ms on / 800 ms off (yes/no)' }],
  },
});

/* ------------------------------------------------------------------ 1.2 */
Game.levels.push({
  id: 'c1-serial', chapter: 1, title: 'Talk to me — and don\'t hang',
  story: 'The XIAO has no screen, so it talks over USB to the serial monitor. But in the vineyard nothing is plugged into that USB socket. A sketch that waits for a listener forever never gets to work.',
  concepts: [
    { term: 'Serial monitor', html: 'The Arduino IDE window that shows text your board prints with <code>Serial.print()</code>. <code>Serial.begin(115200)</code> starts it; 115200 is the speed (baud).' },
    { term: 'Native USB', html: 'The XIAO\'s ESP32-S3 speaks USB itself. <code>Serial</code> becomes "true" only when a computer has opened the port. On a phone charger or a battery, it never does.' },
    { term: 'Bounded wait', html: 'A wait with a time limit: <code>while (!Serial && millis() - t0 < 1500) delay(10);</code>. <code>millis()</code> is the time since boot in milliseconds. A bare <code>while (!Serial);</code> waits forever without a computer (lesson 13).' },
    { term: 'USB CDC On Boot', html: 'A Tools menu setting for the XIAO. <b>Enabled</b> sends <code>Serial</code> over the USB cable. Disabled sends it to pins nobody is listening to.' },
  ],
  task: 'Print <code>Node 1 awake</code> once, then <code>uptime N s</code> every second while the LED keeps flashing (on 200 ms / off 800 ms). The game runs it twice: once on your PC\'s USB, once on a phone charger with no computer. On the charger the LED must start within 2.5 s of power-on.',
  sketches: [{ id: 'main', name: 'Hello', target: 'node1', board: 'xiao', main: 'Hello.ino', files: { 'Hello.ino':
`// Hello — words on the serial monitor, without hanging on battery
// Tools: Board XIAO_ESP32S3 · Port COM3 · USB CDC On Boot: Enabled

#define LED_PIN 21

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(115200);
  while (!Serial);          // wait for the serial monitor
  Serial.println("Node 1 awake");
}

void loop() {
  digitalWrite(LED_PIN, LOW);
  delay(200);
  digitalWrite(LED_PIN, HIGH);
  delay(800);
  // print "uptime N s" here
}
` } }],
  scene: { boards: [XIAO_USB], durationS: 8 },
  runs: [
    { label: 'Run 1 — on your PC\'s USB' },
    { label: 'Run 2 — on a phone charger (no computer)', patch: s => { s.boards[0].power = 'charger'; } },
  ],
  objectives: [
    { id: 'hello', text: 'Run 1: the monitor shows "Node 1 awake"', check: R => {
      if (R.lines('node1', 0).some(l => /Node 1 awake/.test(l))) return true;
      if (R.lines('node1', 0, true).some(l => /Node 1 awake/.test(l))) return 'The board printed it, but not over USB. Check Tools > USB CDC On Boot: Enabled.';
      return 'Nothing reached the monitor. Did Serial.begin(115200) run before println?';
    } },
    { id: 'uptime', text: 'Run 1: "uptime N s" about once a second', check: R => {
      const ls = R.lines('node1', 0).filter(l => /uptime\s+\d+\s*s/.test(l));
      return ls.length >= 4 ? true : `Found ${ls.length} "uptime N s" lines in 8 s. Print one per loop with Serial.printf("uptime %lu s\\n", millis() / 1000);`;
    } },
    { id: 'nohang', text: 'Run 2: on a charger, the LED still flashes', check: R => {
      const t = H.toggles(R, 'node1', 21, 1);
      return t.length >= 4 ? true : 'On the charger the LED never flashed: setup() is stuck. Without a computer, while (!Serial) waits forever (lesson 13). Give the wait a time limit.';
    } },
    { id: 'fast', text: 'Run 2: the first flash comes within 2.5 s of power-on', check: R => {
      const t = H.toggles(R, 'node1', 21, 1);
      if (!t.length) return 'No flash at all.';
      return t[0].t <= 2.5e6 ? true : `First flash after ${H.fmtS(t[0].t)}. Keep the wait to 1–2 s.`;
    } },
  ],
  hints: [
    'Replace the bare wait with <code>unsigned long t0 = millis(); while (!Serial && millis() - t0 < 1500) delay(10);</code>',
    '<code>Serial.printf("uptime %lu s\\n", millis() / 1000);</code> prints the seconds since boot. <code>%lu</code> is the format for an unsigned long.',
  ],
  solution: { sketches: { main: { 'Hello.ino':
`#define LED_PIN 21

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);   // bounded
  Serial.println("Node 1 awake");
}

void loop() {
  digitalWrite(LED_PIN, LOW);
  delay(200);
  digitalWrite(LED_PIN, HIGH);
  delay(800);
  Serial.printf("uptime %lu s\\n", millis() / 1000);
}
` } } },
  mistakes: [
    { name: 'bare while(!Serial)', fails: 'nohang', sketches: { main: { 'Hello.ino': '#define LED_PIN 21\nvoid setup(){pinMode(LED_PIN,OUTPUT);Serial.begin(115200);while(!Serial);Serial.println("Node 1 awake");}\nvoid loop(){digitalWrite(LED_PIN,LOW);delay(200);digitalWrite(LED_PIN,HIGH);delay(800);Serial.printf("uptime %lu s\\n",millis()/1000);}' } } },
    { name: 'CDC disabled', fails: 'hello', tools: { main: { cdc: false } } },
  ],
  real: {
    title: 'The bounded wait on your XIAO', item: 'Status: "Sketches with the bounded serial wait 🔁 re-run"',
    tools: ['XIAO', 'USB data cable', 'Any USB phone charger'],
    actions: [
      'Upload with Tools > USB CDC On Boot: Enabled, open the serial monitor at 115200: you should see "Node 1 awake" and the uptime lines.',
      'Unplug from the PC and plug the XIAO into a phone charger: the LED must start flashing within about 2 s.',
      'Put back a bare while (!Serial); and repeat on the charger: the LED stays dark. That is lesson 13, seen with your own eyes.',
    ],
    expect: [{ what: 'On the charger', value: 'LED flashing within ~2 s', label: 'game', source: 'SERIAL_WAIT_MS 1500 in your sketch' }],
    record: [{ id: 'bounded_ok', label: 'LED flashes on the charger (yes/no)' }],
  },
});

/* ------------------------------------------------------------------ chapter 2 bench */
const PIR_BENCH_PARTS = [
  { id: 'node1', type: 'xiao', board: 'node1', label: 'XIAO node 1', x: 70, y: 70 },
  { id: 'pir1', type: 'hcsr501', label: 'HC-SR501', x: 420, y: 90 },
];
const PIR_WIRES = [['pir1.VCC', 'node1.3V3'], ['pir1.GND', 'node1.GND'], ['pir1.OUT', 'node1.D0']];
const WARMUP_NOTE = 'The HC-SR501 needs about a minute to settle after power-on and can fire up to three times meanwhile [DS]. The game runs fast-forward through it.';

/* ------------------------------------------------------------------ 2.1 */
Game.levels.push({
  id: 'c2-wire-pir', chapter: 2, title: 'Wire the watcher',
  story: 'Two AM312s died in April because their supply went on backwards (M-14). The HC-SR501 has its pins labelled — under the white lens cap. Today you wire it to the XIAO, the way your June bench test did.',
  concepts: [
    { term: 'VCC, GND, OUT', html: '<b>VCC</b> is the supply input (+), <b>GND</b> is ground (0 V, the return path), <b>OUT</b> is the signal: HIGH (about 3.3 V) when the sensor sees motion, LOW otherwise.' },
    { term: 'Ground must be shared', html: 'A signal is a voltage measured <i>against ground</i>. Two boards that talk need their GNDs joined, or the HIGH on one means nothing to the other.' },
    { term: 'H pad', html: 'A pad on the HC-SR501 board. On your unit, feeding it held OUT high (M-04). Leave it unconnected (lesson 7).' },
    { term: 'Multimeter', html: 'Your meter: <b>V</b> mode reads the voltage between its two probes; <b>Ω</b> (continuity) mode beeps when two points are joined, with the power off.' },
  ],
  task: 'On the <b>Bench</b> tab, wire the PIR to the XIAO: VCC to <b>3V3</b>, GND to <b>GND</b>, OUT to <b>D0</b>. The sketch is written for you: it prints every change on D0. Then Upload. ' + WARMUP_NOTE,
  sketches: [{ id: 'main', name: 'PirTest', target: 'node1', board: 'xiao', main: 'PirTest.ino', files: { 'PirTest.ino':
`// PirTest — prints every change of the PIR output
// Tools: Board XIAO_ESP32S3 · Port COM3 · USB CDC On Boot: Enabled

#define PIR_PIN 1   // D0 is GPIO1 (M-01)

int last = -1;

void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);
  pinMode(PIR_PIN, INPUT);
  Serial.println("PIR test");
}

void loop() {
  int now = digitalRead(PIR_PIN);
  if (now != last) {
    Serial.printf("%lu s  PIR %s\\n", millis() / 1000, now ? "HIGH" : "LOW");
    last = now;
  }
  delay(50);
}
` } }],
  bench: { parts: PIR_BENCH_PARTS, wires: [], hint: 'Click a pin, then another pin, to run a wire. Click a wire to delete it.' },
  scene: { boards: [XIAO_USB], durationS: 100, speed: 10,
    pirs: [{ id: 'pir1', x: 0, y: 0, facing: 0, sens: 0.4, delayS: 5, mode: 'L' }],
    actors: [{ name: 'You, walking past', kind: 'person', path: [[74, 6, -3], [80, 3, 0], [86, 6, 3]] }] },
  objectives: [
    { id: 'safe', text: 'Nothing wired in a way that damages a part', check: R => R.run().damage.length ? R.run().damage[0].msg : true },
    { id: 'power', text: 'The PIR is powered from the XIAO\'s 3V3 pin', check: R => {
      const c = R.world().circuit;
      if (c.connected('pir1.VCC', 'node1.GND') && c.connected('pir1.GND', 'node1.3V3')) return 'VCC and GND are swapped. Check the labels under the lens cap, and the polarity with the multimeter, before power.';
      if (!c.connected('pir1.VCC', 'node1.3V3')) return c.connected('pir1.VCC', 'node1.5V') ? 'VCC is on 5V. That pin is live only on USB; in the post the supply is 3.3 V class. Use 3V3, as on your bench (M-02).' : 'PIR VCC is not on the XIAO\'s 3V3 pin.';
      if (!c.connected('pir1.GND', 'node1.GND')) return 'PIR GND is not joined to the XIAO\'s GND: no return path, no power.';
      return true;
    } },
    { id: 'h', text: 'The H pad is left unconnected', check: R => R.world().circuit.netPins.get(R.world().circuit.netOf('pir1', 'H')).length > 1 ? 'Something is wired to the H pad. On your unit that held OUT high (M-04, lesson 7).' : true },
    { id: 'seen', text: 'The sketch sees your walk past the sensor', check: R => {
      const c = R.world().circuit;
      if (c.connected('pir1.OUT', 'node1.D1')) return 'OUT is on D1 (GPIO2). The sketch reads GPIO1 = D0 (M-01: GPIO2 saw nothing, GPIO1 worked). With nothing on D0 it floats and reads random noise.';
      if (!c.connected('pir1.OUT', 'node1.D0')) return 'PIR OUT does not reach D0, so D0 floats: the HIGH/LOW lines you see are noise.';
      const late = R.linesT('node1').filter(l => /PIR HIGH/.test(l.text) && l.t > 70e6);
      return late.length ? true : 'D0 never went HIGH when you walked past.';
    } },
  ],
  hints: [
    'Three wires: <code>HC-SR501 VCC → XIAO 3V3</code>, <code>HC-SR501 GND → XIAO GND</code>, <code>HC-SR501 OUT → XIAO D0</code>.',
    'D0 on the board is GPIO1 in code. That is why the sketch says <code>#define PIR_PIN 1</code>.',
  ],
  solution: { wires: PIR_WIRES },
  mistakes: [
    { name: 'OUT on D1', fails: 'seen', wires: [['pir1.VCC', 'node1.3V3'], ['pir1.GND', 'node1.GND'], ['pir1.OUT', 'node1.D1']] },
    { name: 'VCC and GND swapped', fails: 'power', wires: [['pir1.GND', 'node1.3V3'], ['pir1.VCC', 'node1.GND'], ['pir1.OUT', 'node1.D0']] },
    { name: 'H pad fed', fails: 'h', wires: [['pir1.VCC', 'node1.3V3'], ['pir1.GND', 'node1.GND'], ['pir1.OUT', 'node1.D0'], ['pir1.H', 'node1.3V3']] },
  ],
  real: {
    title: 'The same three wires, for real', item: 'Matches the bench wiring behind M-01 to M-07 ✅',
    warning: 'Polarity first. Before you power a sensor, find VCC and GND on its label (under the lens cap on the HC-SR501), and check each wire against it. Two AM312s were destroyed by a reversed supply (M-14, lesson 1).',
    tools: ['Multimeter (DC volts, continuity)', 'Three jumper wires'],
    actions: [
      'With USB unplugged, wire VCC → 3V3, GND → GND, OUT → D0. Leave H alone.',
      'Continuity check, power still off: each wire beeps between its two ends.',
      'Plug in USB. Meter on DC volts, black probe on GND, red on 3V3: expect about 3.3 V (you measured that in M-03).',
      'Upload the sketch, wait a minute, wave a hand at 2–3 m.',
    ],
    expect: [{ what: 'XIAO 3V3 to GND', value: 'about 3.3 V', label: 'M', source: 'M-03, your multimeter, on USB' }],
    record: [{ id: 'v3v3', label: '3V3 to GND', unit: 'V' }],
  },
});

/* ------------------------------------------------------------------ 2.2 */
const LOCKED_PIR = PIR_WIRES.map(([a, b]) => ({ a, b }));
Game.levels.push({
  id: 'c2-tune', chapter: 2, title: 'Tune out the false alarms',
  story: 'In June the PIR fired again and again while you sat at the bench (M-06). Sensitivity was at maximum. Real triggers in the vineyard are days or weeks apart; false ones would empty the battery.',
  concepts: [
    { term: 'Sensitivity pot', html: 'A small screw on the HC-SR501 (a potentiometer). Turned up, the sensor reaches further (about 3–7 m [DS]) and notices smaller movements — like you shifting in your chair.' },
    { term: 'Time-delay pot', html: 'How long OUT stays HIGH after a trigger. At minimum about 5 s [DS]. Short is what you want: the camera node does its own timing.' },
    { term: 'Jumper L / H', html: '<b>L</b> (single trigger): OUT falls after the delay even if motion goes on. <b>H</b> (repeat trigger): OUT stays HIGH while motion continues. The design leans to L so a node can always switch off (§5, candidate A).' },
    { term: 'Edge vs level', html: 'A <b>level</b> is HIGH or LOW right now. An <b>edge</b> is the moment it changes. Count edges (LOW→HIGH), or one person becomes hundreds of "motions".' },
  ],
  task: 'Write a counter that prints <code>Motion #N</code> once per PIR pulse — on the LOW→HIGH edge — and ignores the first 60 s while the sensor warms up. Then, on the <b>Bench</b> tab, click the PIR and set its pots: nobody sitting still at 1 m may trigger it, but someone walking past at 5 m must.',
  sketches: [{ id: 'main', name: 'PirCounter', target: 'node1', board: 'xiao', main: 'PirCounter.ino', files: { 'PirCounter.ino':
`// PirCounter — one count per motion, after warm-up
// Tools: Board XIAO_ESP32S3 · Port COM3 · USB CDC On Boot: Enabled

#define PIR_PIN    1        // D0 = GPIO1
#define WARMUP_MS  60000    // HC-SR501 settles in about a minute [DS]

int count = 0;

void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);
  pinMode(PIR_PIN, INPUT);
}

void loop() {
  if (digitalRead(PIR_PIN) == HIGH) {
    count++;
    Serial.printf("Motion #%d at %lu s\\n", count, millis() / 1000);
  }
  delay(50);
}
` } }],
  bench: { parts: PIR_BENCH_PARTS, wires: LOCKED_PIR, adjustable: ['pir1'] },
  scene: { boards: [XIAO_USB], durationS: 170, speed: 10,
    pirs: [{ id: 'pir1', x: 0, y: 0, facing: 0, sens: 1.0, delayS: 5, mode: 'L' }],
    actors: [
      { name: 'You, at the bench', kind: 'person', still: true, path: [[0, 1, 0.2], [170, 1, 0.2]] },
      { name: 'A walker at 5 m', kind: 'person', path: [[92, 4.8, -4], [96, 4.8, 0], [100, 4.8, 4]] },
      { name: 'A second walker', kind: 'person', path: [[142, 4.8, 4], [146, 4.8, 0], [150, 4.8, -4]] },
    ] },
  objectives: [
    { id: 'warm', text: 'Nothing is counted in the first 60 s', check: R => {
      const early = R.linesT('node1').filter(l => /Motion #/.test(l.text) && l.t < 60e6);
      return early.length ? `Counted ${early.length} during warm-up. Skip counting while millis() < WARMUP_MS.` : true;
    } },
    { id: 'edges', text: 'One "Motion" line per PIR pulse', check: R => {
      const pulses = R.world().telemetry.pirPulses.filter(p => p.t >= 61.5e6).length;
      const lines = R.linesT('node1').filter(l => /Motion #/.test(l.text) && l.t >= 60e6).length;
      if (lines === pulses) return true;
      if (lines > pulses * 3) return `${lines} lines for ${pulses} pulses: you count the level (every 50 ms while HIGH). Remember the last reading and count only LOW→HIGH.`;
      return `${lines} lines for ${pulses} pulses.`;
    } },
    { id: 'quiet', text: 'Sitting still at 1 m does not trigger it', check: R => {
      const bad = R.world().telemetry.pirPulses.filter(p => /body heat/.test(p.why) && p.t > 60e6).length;
      return bad ? `It fired ${bad} times while you sat still: sensitivity is too high (M-06). Turn it down.` : true;
    } },
    { id: 'reach', text: 'Both walkers at 5 m are counted', check: R => {
      const pir = R.world().pirs.get('pir1');
      if (pir.rangeM() < 4.8) return `With this sensitivity the sensor reaches about ${pir.rangeM().toFixed(1)} m in the game's model — not far enough for the walkers.`;
      const n = R.world().telemetry.pirPulses.filter(p => p.why === 'motion' && p.t > 90e6).length;
      return n >= 2 ? true : `Only ${n} of the 2 walkers triggered it.`;
    } },
  ],
  hints: [
    'Keep the previous reading: <code>static int last = LOW;</code> then count when <code>now == HIGH && last == LOW</code>.',
    'Warm-up: wrap the counting in <code>if (millis() > WARMUP_MS) { ... }</code> — but still update <code>last</code>.',
    'In the game, sensitivity sets reach as about 3 m + 4 m × setting; small movements (you at the bench) register only near the top of the range. Find the window between the two.',
  ],
  solution: { props: { pir1: { sens: 0.55, delayS: 5, mode: 'L' } }, sketches: { main: { 'PirCounter.ino':
`#define PIR_PIN    1
#define WARMUP_MS  60000

int count = 0;
int last = LOW;

void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);
  pinMode(PIR_PIN, INPUT);
}

void loop() {
  int now = digitalRead(PIR_PIN);
  if (now == HIGH && last == LOW && millis() > WARMUP_MS) {
    count++;
    Serial.printf("Motion #%d at %lu s\\n", count, millis() / 1000);
  }
  last = now;
  delay(50);
}
` } } },
  mistakes: [
    { name: 'counts levels', fails: 'edges', props: { pir1: { sens: 0.55 } }, sketches: { main: { 'PirCounter.ino': '#define PIR_PIN 1\nint count=0;\nvoid setup(){Serial.begin(115200);pinMode(PIR_PIN,INPUT);}\nvoid loop(){if(millis()>60000&&digitalRead(PIR_PIN)==HIGH){count++;Serial.printf("Motion #%d\\n",count);}delay(50);}' } } },
    { name: 'sensitivity left at max', fails: 'quiet', useSolutionCode: true, props: { pir1: { sens: 1.0 } } },
    { name: 'sensitivity too low', fails: 'reach', useSolutionCode: true, props: { pir1: { sens: 0.2 } } },
  ],
  real: {
    title: 'Set your pots', item: 'Next-steps item 6 (HC-SR501) — and §5 "PIR settings"',
    tools: ['HC-SR501 on the XIAO, as wired in 2.1', 'A small screwdriver'],
    actions: [
      'Time delay pot to minimum (§5).',
      'Start with sensitivity low and work up (lesson 5) until a walk past at 3–5 m triggers it [E] and sitting still at the bench does not.',
      'Write down where the jumper is (L or H) and where each pot points — that answers part of Q8.',
    ],
    expect: [{ what: 'OUT pulse at minimum delay', value: 'a few seconds', label: 'DS', source: 'HC-SR501 sheets; shortest pulse not yet measured (K-05)' }],
    record: [{ id: 'jumper', label: 'Jumper position (L/H)' }, { id: 'pulse_s', label: 'Shortest OUT pulse', unit: 's' }],
  },
});

/* ------------------------------------------------------------------ 2.3 */
const WALKERS = Array.from({ length: 10 }, (_, i) => { const t = 70 + i * 15; return { name: 'Walker ' + (i + 1), kind: 'person', path: [[t, 4, -3], [t + 3, 4, 0], [t + 6, 4, 3]] }; });
Game.levels.push({
  id: 'c2-ext0', chapter: 2, title: 'Sleep until motion',
  story: 'An awake XIAO burns tens of milliamps doing nothing. In April you put it to sleep and let the PIR wake it: the counter reached 9 (M-07). The gate in K-09 is stricter: 10 walks, 10 wakes, no more, no less.',
  concepts: [
    { term: 'Deep sleep', html: 'Almost everything in the chip switches off; only a tiny always-on part keeps watch. Waking is a <b>reboot</b>: setup() runs again and normal variables start from zero.' },
    { term: 'EXT0 wake', html: '<code>esp_sleep_enable_ext0_wakeup(GPIO_NUM_1, 1)</code> wakes the chip when GPIO1 is HIGH. It watches the <b>level</b>, not an edge: if the pin is still HIGH when you go back to sleep, you wake again at once.' },
    { term: 'RTC_DATA_ATTR', html: 'Put before a variable, it lives in RTC memory, which stays powered in deep sleep: <code>RTC_DATA_ATTR int wakes = 0;</code> keeps counting across wakes. Power removed? Lost (§5).' },
    { term: 'Board vs chip current', html: 'The chip sleeps in microamps; the whole XIAO Sense board draws about 3 mA asleep [DS] (lesson 11). That is why the design cuts its power instead.' },
  ],
  task: 'Count wakes caused by the PIR in an <code>RTC_DATA_ATTR</code> variable and print <code>Wake #N</code> on each. Before sleeping again, wait (at most 10 s) for the PIR to go LOW, so one pulse gives one wake. Ten people walk past; the count must end at exactly 10.',
  sketches: [{ id: 'main', name: 'PirWake', target: 'node1', board: 'xiao', main: 'PirWake.ino', files: { 'PirWake.ino':
`// PirWake — deep sleep, woken by the PIR on GPIO1 (EXT0)
// Tools: Board XIAO_ESP32S3 · Port COM3 · USB CDC On Boot: Enabled

#include <esp_sleep.h>

#define PIR_PIN 1   // D0

int wakes = 0;      // hmm: does this survive deep sleep?

void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);
  pinMode(PIR_PIN, INPUT);

  if (esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_EXT0) {
    wakes++;
    Serial.printf("Wake #%d\\n", wakes);
  }

  esp_sleep_enable_ext0_wakeup(GPIO_NUM_1, 1);   // wake when GPIO1 is HIGH
  esp_deep_sleep_start();
}

void loop() {}
` } }],
  bench: { parts: PIR_BENCH_PARTS, wires: LOCKED_PIR },
  scene: { boards: [XIAO_USB], durationS: 230, speed: 20,
    pirs: [{ id: 'pir1', x: 0, y: 0, facing: 0, sens: 0.5, delayS: 5, mode: 'L' }],
    actors: WALKERS },
  objectives: [
    { id: 'count', text: 'The last line printed is "Wake #10"', check: R => {
      const ws = R.lines('node1').map(l => /Wake #(\d+)/.exec(l)).filter(Boolean).map(m => +m[1]);
      if (!ws.length) return 'No "Wake #N" line. Does the board reach deep sleep, and is EXT0 on GPIO_NUM_1?';
      const last = ws[ws.length - 1];
      if (last === 10) return true;
      if (ws.every(x => x === 1)) return 'Always "Wake #1": a normal variable starts again from 0 at every wake. Mark it RTC_DATA_ATTR.';
      if (last > 10) return `Wake #${last}: some pulses woke it more than once. EXT0 watches the level: wait for the PIR to go LOW before sleeping again.`;
      return `Ended at Wake #${last} of 10.`;
    } },
    { id: 'one', text: 'Exactly one wake per PIR pulse', check: R => {
      const pulses = R.world().telemetry.pirPulses.filter(p => p.t > 61e6).length;
      const wakes = R.ev('wake', 'node1').filter(e => e.t > 61e6).length;
      return wakes === pulses ? true : `${wakes} wakes for ${pulses} pulses after warm-up.`;
    } },
    { id: 'asleep', text: 'The board sleeps most of the time', check: R => {
      const b = R.board('node1');
      const awake = (b.busyUs || 0);
      return b.state === 'sleep' ? true : `At the end the board is ${b.state}, not asleep.`;
    } },
  ],
  hints: [
    '<code>RTC_DATA_ATTR int wakes = 0;</code> — the initial 0 is applied only at power-on, not at each wake.',
    'Before sleeping: <code>unsigned long t1 = millis(); while (digitalRead(PIR_PIN) == HIGH && millis() - t1 < 10000) delay(20);</code>',
  ],
  solution: { sketches: { main: { 'PirWake.ino':
`#include <esp_sleep.h>

#define PIR_PIN 1   // D0

RTC_DATA_ATTR int wakes = 0;   // survives deep sleep

void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);
  pinMode(PIR_PIN, INPUT);

  if (esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_EXT0) {
    wakes++;
    Serial.printf("Wake #%d\\n", wakes);
  }

  // EXT0 is level-triggered: let the pulse end first (bounded).
  unsigned long t1 = millis();
  while (digitalRead(PIR_PIN) == HIGH && millis() - t1 < 10000) delay(20);

  esp_sleep_enable_ext0_wakeup(GPIO_NUM_1, 1);
  esp_deep_sleep_start();
}

void loop() {}
` } } },
  mistakes: [
    { name: 'plain int counter', fails: 'count', sketches: { main: { 'PirWake.ino': '#include <esp_sleep.h>\nint wakes=0;\nvoid setup(){Serial.begin(115200);pinMode(1,INPUT);if(esp_sleep_get_wakeup_cause()==ESP_SLEEP_WAKEUP_EXT0){wakes++;Serial.printf("Wake #%d\\n",wakes);}unsigned long t1=millis();while(digitalRead(1)==HIGH&&millis()-t1<10000)delay(20);esp_sleep_enable_ext0_wakeup(GPIO_NUM_1,1);esp_deep_sleep_start();}\nvoid loop(){}' } } },
    { name: 'no wait for LOW', fails: 'one', sketches: { main: { 'PirWake.ino': '#include <esp_sleep.h>\nRTC_DATA_ATTR int wakes=0;\nvoid setup(){Serial.begin(115200);pinMode(1,INPUT);if(esp_sleep_get_wakeup_cause()==ESP_SLEEP_WAKEUP_EXT0){wakes++;Serial.printf("Wake #%d\\n",wakes);}esp_sleep_enable_ext0_wakeup(GPIO_NUM_1,1);esp_deep_sleep_start();}\nvoid loop(){}' } } },
  ],
  real: {
    title: 'The 10/10 wake gate', item: 'Next-steps item 5 · closes K-09 (re-run with SK-04)',
    tools: ['XIAO + HC-SR501 as wired', 'A meter with a mA range for the sleep current — which meter you have is still open (Q6)'],
    actions: [
      'Upload, wait a minute for warm-up, then walk past 10 times, at least 10 s apart.',
      'The monitor may lose the port while the XIAO sleeps (lesson 19); the count is printed after each wake.',
      'Only if your meter has a mA range: the sleep current on battery, camera attached, no SD card. Without one, record the 10/10 count only.',
    ],
    expect: [{ what: 'XIAO Sense board, deep sleep', value: '3 mA', label: 'DS', source: 'Seeed figure in REFERENCE.md; not measured on yours' }],
    record: [{ id: 'gate', label: 'Wakes counted for 10 walks' }, { id: 'sleep_ma', label: 'Deep-sleep current (if measured)', unit: 'mA' }],
  },
});
})(typeof globalThis !== 'undefined' ? globalThis : this);
