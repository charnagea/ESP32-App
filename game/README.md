# Night Shift

A PC game that teaches you to build and program the Vineyard Smart Post, hardware and software together.

- **Your code really runs.** A C++ interpreter runs your Arduino sketches on simulated boards: an XIAO ESP32-S3 Sense and the LILYGO T-SIM7600E-H's ESP32. If the code is wrong, it fails the way it would on the bench. The compiler errors, the deep-sleep traps, the ESP-NOW callback signatures of core 3.3.8 and Guru Meditation crashes all behave as they do on the real boards.
- **Your wiring is checked electrically.** On the workbench you run the wires yourself. A reversed diode, a floating ON pin, swapped VCC/GND, a missing ground or a fed H pad either does nothing or "damages" a part.
- **You solder.** A soldering bench walks you through every joint of one camera node: the right pad, enough heat, the right amount of solder, and the order (solder away first, then the iron).
- **Each level ends at your real bench.** A checkpoint card for your hardware tells you what to do and what to expect, and has fields to write down what you measure. It is tied to the next steps in PROJECT-STATE.md. The last level exports your sketches as Arduino IDE folders, a build sheet, and a report of your readings to paste into the Project chat.

## Chapters

1. First light: blink GPIO21 (active-low); a serial wait that cannot hang on battery.
2. The watcher: wire the HC-SR501; tune out false alarms (edges and warm-up); EXT0 deep-sleep wake, 10 walks = 10 wakes.
3. Radio: the hub listens (core 3.3.8 callbacks, M-09; the MAC read of M-10); the node speaks (HelloMsg; FAILED/DELIVERED, M-08).
4. The power gate: wire one corner of §5 (TPS22918, BAT54C, 470 kΩ, PIR feed); HOLD on and let go (requirement 4); solder the corner.
5. The hub wakes: the WAKE diode-OR into GPIO39 with the EXT1 level trap; holding the modem pins through sleep; calibrating the battery reading against the multimeter (I-07).
6. Pictures: camera with PSRAM; chunked transfer with CRC and ACK over a lossy link.
7. The modem: AT terminal (PWRKEY, line endings); off means off (K-01); HTTP upload.
8. Night shift: debug the whole post (three planted bugs, two of them real ones the simulator found in the course's own code); a week of December fog (governor, false triggers, calibration).
9. Bring it home: size the riser and its fuse (L-1, L-8, K-21); export everything.

## What is real and what is modelled

Every number the simulation uses is listed in the game under **The numbers behind it**, labelled [DS] (datasheet or vendor, with its source) or [E] (estimate or game choice). None is a measurement of your boards. Things the game cannot know are marked [unverified] on the drawings: the XIAO edge pin order, the HC-SR501 pin order, the BAT54C pinout, PWRKEY polarity, and whether GPIO39 reaches a header on your LILYGO (Q2).

The firmware in this game, and in `firmware/` of this repo, is **untested on hardware**. It has only run in this simulator and been compiled in CI against esp32 core 3.3.8.

## Layout

- `src/index.html`: the page. It loads `engine/` (C++ front end, VM, compiler), `sim/` (boards, circuit, world, model numbers), `game/` (levels, runner, embedded reference firmware), `ui/` (interface) and `vendor/codemirror` (the CodeMirror 5.65.18 stylesheet and licence; the editor scripts load from jsDelivr, and without them the editor falls back to a plain text box).
- `tests/levels.test.js`: for every level, the solution must pass every objective, and each listed mistake must fail the objective it names. Run with `node tests/levels.test.js`.
- `tests/export-sketches.js`: writes every level's solution as an Arduino sketch folder. CI compiles them all with arduino-cli and esp32 core 3.3.8, so code that passes in the game also compiles for real.
- `tests/probes/`: two compiler probes, for default arguments and for `[[noreturn]]` on functions defined after their first use. On esp32 core 3.3.8 (CI build 3) both fail, as the course says: a function with default arguments gets no generated prototype, so it is "not declared in this scope" above its definition, and a `[[noreturn]]` function gets a prototype without the attribute, which GCC rejects. The game's compiler reports the same two errors.

To run it locally, serve `src/` with any static web server (for example `python3 -m http.server` in `src/`) and open `index.html`.
