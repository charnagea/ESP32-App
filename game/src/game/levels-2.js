/* Night Shift — chapters 3 to 5: the radio link, the power gate, the hub's wake line. */
(function (G) {
'use strict';
const SP = G.SP, Game = SP.Game, H = Game.H;

Game.chapters.push(
  { n: 3, title: 'Radio', blurb: 'ESP-NOW between the XIAO and the LILYGO, with the callback types core 3.3.8 insists on.' },
  { n: 4, title: 'The power gate', blurb: 'One corner of §5: a load switch that powers the camera only when the PIR fires — wired, coded, soldered.' },
  { n: 5, title: 'The hub wakes', blurb: 'The WAKE line, pins that stay put through sleep, and a battery reading you can trust.' },
);

const fmtMacRe = mac => mac.map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(':');
const HUB_MAC_S = fmtMacRe(Game.MACS.hub), NODE_MAC_S = fmtMacRe(Game.MACS.node1);

/* ------------------------------------------------------------------ 3.1 */
const NODE_TEXT_SENDER = `// Given: node 1 says hello every 2 s (runs on the XIAO, on a phone charger)
#include <WiFi.h>
#include <esp_now.h>

static const uint8_t HUB_MAC[6] = {0xE0, 0x8C, 0xFE, 0x75, 0x9F, 0x8C};
int n = 0;

void setup() {
  WiFi.mode(WIFI_STA);
  WiFi.setChannel(1);
  esp_now_init();
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, HUB_MAC, 6);
  peer.channel = 1;
  esp_now_add_peer(&peer);
}

void loop() {
  char msg[32];
  int len = snprintf(msg, sizeof(msg), "Hello from XIAO #%d", ++n);
  esp_now_send(HUB_MAC, (const uint8_t *)msg, len);   // no '\\0' is sent
  delay(2000);
}
`;
Game.levels.push({
  id: 'c3-listen', chapter: 3, title: 'The hub listens',
  story: 'In April the hub printed "Received 19 bytes from 1C:DB:D4:74:3F:F0" (M-08) — after the compiler rejected the receive function from an online tutorial (M-09). Here is that tutorial code again. Make it compile, and make the hub print its own address correctly too (M-10).',
  concepts: [
    { term: 'ESP-NOW', html: 'Espressif\'s direct radio link between ESP32 chips, with no Wi-Fi router. A sender names the receiver by its <b>MAC address</b>, the six-byte hardware address of its radio.' },
    { term: 'Callback', html: 'A function you hand to a library, which calls it later — here, when a message arrives. It runs in the Wi-Fi task, not in loop(), so keep it short.' },
    { term: 'Function signature', html: 'A function\'s return type and parameter types. A callback must match the signature the library expects exactly. Core 3.x changed ESP-NOW\'s (lesson 4): the receive callback now gets <code>const esp_now_recv_info_t *info</code> and finds the sender in <code>info-&gt;src_addr</code>.' },
    { term: 'Channel', html: 'Both radios must sit on the same Wi-Fi channel. <code>WiFi.setChannel(1)</code> sets it; <code>WiFi.channel()</code> only reads it (lesson 14).' },
  ],
  task: 'Fix the receive callback for core 3.3.8 and print each message as <code>Received N bytes from XX:XX:…</code> followed by its text. Print the hub\'s own MAC with <code>esp_wifi_get_mac()</code> — right after <code>WiFi.mode()</code>, <code>WiFi.macAddress()</code> gave you 00:00:00:00:00:00. Tools: board <b>ESP32 Wrover Module</b>, port <b>COM4</b>.',
  sketches: [{ id: 'main', name: 'HubListen', target: 'hub', board: 'lilygo', main: 'HubListen.ino', files: { 'HubListen.ino':
`// HubListen — print every ESP-NOW message (LILYGO, ESP32 Wrover Module, COM4)
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>

// From an online tutorial (written for core 2.x)
void onDataRecv(const uint8_t *mac, const uint8_t *data, int len) {
  Serial.printf("Received %d bytes from %02X:%02X:%02X:%02X:%02X:%02X\\n",
                len, mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  // print the text too: it arrives WITHOUT a terminating '\\0'
}

void setup() {
  Serial.begin(115200);
  delay(300);
  WiFi.mode(WIFI_STA);
  WiFi.setChannel(1);
  Serial.println("Hub MAC " + WiFi.macAddress());
  if (esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW init failed");
    return;
  }
  esp_now_register_recv_cb(onDataRecv);
}

void loop() {
  delay(1000);
}
` } }],
  given: [{ target: 'node1', board: 'xiao', main: 'NodeHello.ino', files: { 'NodeHello.ino': NODE_TEXT_SENDER } }],
  scene: { boards: [{ id: 'hub', model: 'lilygo', label: 'LILYGO hub', power: 'usb' }, { id: 'node1', model: 'xiao', label: 'XIAO node 1', power: 'charger' }], durationS: 10 },
  objectives: [
    { id: 'mac', text: 'The hub prints its own MAC, ' + HUB_MAC_S, check: R => {
      const t = R.text('hub');
      if (t.includes(HUB_MAC_S)) return true;
      if (/00:00:00:00:00:00/.test(t)) return 'It printed 00:00:00:00:00:00, as in M-10. Read it with esp_wifi_get_mac(WIFI_IF_STA, mac).';
      return 'No line with the hub\'s MAC.';
    } },
    { id: 'from', text: 'Each message is reported with the sender ' + NODE_MAC_S, check: R => {
      const n = R.lines('hub').filter(l => l.includes('Received') && l.includes(NODE_MAC_S)).length;
      return n >= 3 ? true : `${n} "Received … from ${NODE_MAC_S}" lines; expected about 5.`;
    } },
    { id: 'text', text: 'The message text is printed, cleanly', check: R => {
      const ls = R.lines('hub').filter(l => /Hello from XIAO #\d+/.test(l));
      if (ls.length < 3) return 'The text "Hello from XIAO #N" is not printed.';
      if (ls.some(l => !/^Hello from XIAO #\d+$/.test(l.trim()))) return 'Text printed with garbage after it: copy it into a buffer and add the \'\\0\' yourself.';
      return true;
    } },
  ],
  hints: [
    'The new signature: <code>void onDataRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len)</code>, and the sender is <code>info-&gt;src_addr</code>.',
    'Text: <code>char text[251]; int n = len &lt; 250 ? len : 250; memcpy(text, data, n); text[n] = \'\\0\'; Serial.println(text);</code>',
    'MAC: <code>uint8_t mac[6]; esp_wifi_get_mac(WIFI_IF_STA, mac);</code> then print the six bytes with <code>%02X</code>.',
  ],
  solution: { sketches: { main: { 'HubListen.ino':
`#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>

// core 3.3.8 signature (M-09)
void onDataRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  const uint8_t *m = info->src_addr;
  Serial.printf("Received %d bytes from %02X:%02X:%02X:%02X:%02X:%02X\\n",
                len, m[0], m[1], m[2], m[3], m[4], m[5]);
  char text[251];
  int n = len < 250 ? len : 250;
  memcpy(text, data, n);
  text[n] = '\\0';
  Serial.println(text);
}

void setup() {
  Serial.begin(115200);
  delay(300);
  WiFi.mode(WIFI_STA);
  WiFi.setChannel(1);
  uint8_t mac[6];
  esp_wifi_get_mac(WIFI_IF_STA, mac);   // M-10: reliable right away
  Serial.printf("Hub MAC %02X:%02X:%02X:%02X:%02X:%02X\\n",
                mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  if (esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW init failed");
    return;
  }
  esp_now_register_recv_cb(onDataRecv);
}

void loop() {
  delay(1000);
}
` } } },
  mistakes: [
    { name: 'old callback signature', fails: 'from', sketches: { main: { 'HubListen.ino': '#include <WiFi.h>\n#include <esp_now.h>\nvoid onDataRecv(const uint8_t *mac, const uint8_t *data, int len){Serial.printf("Received %d\\n",len);}\nvoid setup(){Serial.begin(115200);WiFi.mode(WIFI_STA);WiFi.setChannel(1);esp_now_init();esp_now_register_recv_cb(onDataRecv);}\nvoid loop(){delay(1000);}' } } },
    { name: 'WiFi.macAddress() too early', fails: 'mac', sketches: { main: { 'HubListen.ino': '#include <WiFi.h>\n#include <esp_now.h>\nvoid onDataRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len){const uint8_t*m=info->src_addr;Serial.printf("Received %d bytes from %02X:%02X:%02X:%02X:%02X:%02X\\n",len,m[0],m[1],m[2],m[3],m[4],m[5]);char t[251];memcpy(t,data,len);t[len]=0;Serial.println(t);}\nvoid setup(){Serial.begin(115200);WiFi.mode(WIFI_STA);WiFi.setChannel(1);Serial.println("Hub MAC "+WiFi.macAddress());esp_now_init();esp_now_register_recv_cb(onDataRecv);}\nvoid loop(){delay(1000);}' } } },
    { name: 'wrong board in Tools', fails: 'mac', tools: { main: { board: 'xiao' } } },
  ],
  real: {
    title: 'Your April link, on core 3.3.8', item: 'Status: ESP-NOW pairing ✅ (M-08) — this is the same test with the fixed callback',
    tools: ['LILYGO on USB (COM4, DIP 1–2 up, 3–4 down)', 'XIAO with the given sender, on any USB power'],
    actions: [
      'Upload the sender to the XIAO (COM3), then your receiver to the LILYGO (COM4).',
      'Serial monitor on COM4 at 115200 baud. The LILYGO\'s serial goes through a USB-serial chip, so the monitor\'s baud must match Serial.begin().',
    ],
    expect: [{ what: 'Hub MAC', value: HUB_MAC_S, label: 'M', source: 'PROJECT-STATE §2' }],
    record: [{ id: 'link_ok', label: 'Messages received (yes/no)' }],
  },
});

/* ------------------------------------------------------------------ 3.2 */
const HUB_HELLO_PRINTER = `// Given: the hub prints every HELLO it gets (LILYGO)
#include <WiFi.h>
#include <esp_now.h>
#include "SmartPostProtocol.h"

void onDataRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  if (len == (int)sizeof(HelloMsg) && data[0] == MSG_HELLO) {
    const HelloMsg *h = (const HelloMsg *)data;
    Serial.printf("HELLO from node %u (pir=%u)\\n", h->nodeId, h->pirHigh);
  } else {
    Serial.printf("Got %d bytes, first byte %u: not a HelloMsg\\n", len, len > 0 ? data[0] : 0);
  }
}

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  WiFi.setChannel(ESPNOW_CHANNEL);
  esp_now_init();
  esp_now_register_recv_cb(onDataRecv);
}

void loop() { delay(1000); }
`;
Game.levels.push({
  id: 'c3-speak', chapter: 3, title: 'The node speaks',
  story: 'Your April test, the other way round: with the hub switched off the XIAO reported FAILED seven times; with it on, DELIVERED (M-08). That difference is the whole point — ESP-NOW only delivers to a radio that is on and listening (lesson 8).',
  concepts: [
    { term: 'struct', html: 'A group of named fields sent as one block of bytes. <code>HelloMsg h = {MSG_HELLO, 1, 0};</code> fills type, nodeId and pirHigh in order. Both boards include the same <code>SmartPostProtocol.h</code>, so they agree on the layout.' },
    { term: 'Peer', html: 'Before sending, tell ESP-NOW about the receiver with <code>esp_now_add_peer()</code>: its MAC and channel.' },
    { term: 'Send callback', html: 'After each frame, ESP-NOW calls your send callback with <code>ESP_NOW_SEND_SUCCESS</code> if the receiver\'s radio acknowledged it. Core 3.3.8 signature: <code>void onDataSent(const wifi_tx_info_t *info, esp_now_send_status_t status)</code>.' },
    { term: 'volatile', html: 'Marks a variable that changes "behind the code\'s back" — in a callback. A loop that calls nothing may read a plain variable once and never again; <code>volatile</code> forces a fresh read every time.' },
  ],
  task: 'Every second, send a <code>HelloMsg</code> (type <code>MSG_HELLO</code>, node 1, pirHigh 0) to the hub, wait up to 200 ms for the send callback, and print <code>DELIVERED</code> or <code>FAILED</code>. The hub is switched on 6 s into the run. Hub MAC: E0:8C:FE:75:9F:8C (PROJECT-STATE §2).',
  sketches: [{ id: 'main', name: 'NodeHello', target: 'node1', board: 'xiao', main: 'NodeHello.ino', readonly: ['SmartPostProtocol.h'], files: { 'NodeHello.ino':
`// NodeHello — send a HelloMsg to the hub every second (XIAO, COM3)
#include <WiFi.h>
#include <esp_now.h>
#include "SmartPostProtocol.h"

#define NODE_ID 1
static const uint8_t HUB_MAC[6] = {0xE0, 0x8C, 0xFE, 0x75, 0x9F, 0x8C};   // [M]

volatile bool txDone = false;
volatile bool txOk = false;

// TODO: the send callback (core 3.3.8 signature): set txOk and txDone

void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);
  WiFi.mode(WIFI_STA);
  WiFi.setChannel(ESPNOW_CHANNEL);
  esp_now_init();
  // TODO: register the send callback
  // TODO: add the hub as a peer
}

void loop() {
  // TODO: send a HelloMsg, wait up to 200 ms for txDone, print DELIVERED or FAILED
  delay(1000);
}
`, 'SmartPostProtocol.h': Game.PROTOCOL_H } }],
  given: [{ target: 'hub', board: 'lilygo', main: 'HubHello.ino', files: { 'HubHello.ino': HUB_HELLO_PRINTER, 'SmartPostProtocol.h': Game.PROTOCOL_H } }],
  scene: { boards: [{ id: 'node1', model: 'xiao', label: 'XIAO node 1', power: 'usb' }, { id: 'hub', model: 'lilygo', label: 'LILYGO hub', power: 'off' }], durationS: 14,
    events: [{ t: 6, do: 'power', board: 'hub', on: true }, { t: 6, do: 'note', text: 'The hub is switched on' }] },
  objectives: [
    { id: 'failed', text: 'While the hub is off, the node reports FAILED', check: R => {
      const n = R.linesT('node1').filter(l => /FAILED/.test(l.text) && l.t < 6e6).length;
      return n >= 3 ? true : `Only ${n} FAILED lines before the hub came on. Print the result of every send.`;
    } },
    { id: 'delivered', text: 'Once the hub is on, the node reports DELIVERED', check: R => {
      const n = R.linesT('node1').filter(l => /DELIVERED/.test(l.text) && l.t > 7e6).length;
      return n >= 3 ? true : `Only ${n} DELIVERED lines after the hub came on. Is the peer added, with the hub's MAC?`;
    } },
    { id: 'hello', text: 'The hub recognises your HelloMsg from node 1', check: R => {
      if (R.lines('hub', 0, true).some(l => /HELLO from node 1\b/.test(l))) return true;
      const odd = R.lines('hub', 0, true).find(l => /not a HelloMsg/.test(l));
      return odd ? 'The hub got bytes but not a HelloMsg: ' + odd + ' — send sizeof(HelloMsg) bytes, type MSG_HELLO.' : 'The hub printed no HELLO.';
    } },
  ],
  hints: [
    '<code>void onDataSent(const wifi_tx_info_t *info, esp_now_send_status_t status) { txOk = (status == ESP_NOW_SEND_SUCCESS); txDone = true; }</code>',
    'Peer: <code>esp_now_peer_info_t peer = {}; memcpy(peer.peer_addr, HUB_MAC, 6); peer.channel = ESPNOW_CHANNEL; esp_now_add_peer(&amp;peer);</code>',
    'Send: <code>HelloMsg h = {MSG_HELLO, NODE_ID, 0}; txDone = false; esp_now_send(HUB_MAC, (const uint8_t *)&amp;h, sizeof(h));</code>',
  ],
  solution: { sketches: { main: { 'NodeHello.ino':
`#include <WiFi.h>
#include <esp_now.h>
#include "SmartPostProtocol.h"

#define NODE_ID 1
static const uint8_t HUB_MAC[6] = {0xE0, 0x8C, 0xFE, 0x75, 0x9F, 0x8C};   // [M]

volatile bool txDone = false;
volatile bool txOk = false;

void onDataSent(const wifi_tx_info_t *info, esp_now_send_status_t status) {
  txOk = (status == ESP_NOW_SEND_SUCCESS);
  txDone = true;
}

void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);
  WiFi.mode(WIFI_STA);
  WiFi.setChannel(ESPNOW_CHANNEL);
  esp_now_init();
  esp_now_register_send_cb(onDataSent);
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, HUB_MAC, 6);
  peer.channel = ESPNOW_CHANNEL;
  peer.encrypt = false;
  esp_now_add_peer(&peer);
}

void loop() {
  HelloMsg h = {MSG_HELLO, NODE_ID, 0};
  txDone = false;
  esp_now_send(HUB_MAC, (const uint8_t *)&h, sizeof(h));
  unsigned long t0 = millis();
  while (!txDone && millis() - t0 < 200) delay(1);
  Serial.println(txDone && txOk ? "DELIVERED" : "FAILED");
  delay(1000);
}
` } } },
  mistakes: [
    { name: 'wrong hub MAC', fails: 'delivered', sketches: { main: { 'NodeHello.ino': '#include <WiFi.h>\n#include <esp_now.h>\n#include "SmartPostProtocol.h"\nstatic const uint8_t HUB_MAC[6]={0xE0,0x8C,0xFE,0x75,0x9F,0x8D};\nvolatile bool txDone=false,txOk=false;\nvoid onDataSent(const wifi_tx_info_t*i,esp_now_send_status_t s){txOk=s==ESP_NOW_SEND_SUCCESS;txDone=true;}\nvoid setup(){Serial.begin(115200);WiFi.mode(WIFI_STA);WiFi.setChannel(1);esp_now_init();esp_now_register_send_cb(onDataSent);esp_now_peer_info_t p={};memcpy(p.peer_addr,HUB_MAC,6);p.channel=1;esp_now_add_peer(&p);}\nvoid loop(){HelloMsg h={MSG_HELLO,1,0};txDone=false;esp_now_send(HUB_MAC,(const uint8_t*)&h,sizeof(h));unsigned long t0=millis();while(!txDone&&millis()-t0<200)delay(1);Serial.println(txDone&&txOk?"DELIVERED":"FAILED");delay(1000);}' } } },
    { name: 'sends text, not the struct', fails: 'hello', sketches: { main: { 'NodeHello.ino': '#include <WiFi.h>\n#include <esp_now.h>\n#include "SmartPostProtocol.h"\nstatic const uint8_t HUB_MAC[6]={0xE0,0x8C,0xFE,0x75,0x9F,0x8C};\nvolatile bool txDone=false,txOk=false;\nvoid onDataSent(const wifi_tx_info_t*i,esp_now_send_status_t s){txOk=s==ESP_NOW_SEND_SUCCESS;txDone=true;}\nvoid setup(){Serial.begin(115200);WiFi.mode(WIFI_STA);WiFi.setChannel(1);esp_now_init();esp_now_register_send_cb(onDataSent);esp_now_peer_info_t p={};memcpy(p.peer_addr,HUB_MAC,6);p.channel=1;esp_now_add_peer(&p);}\nvoid loop(){const char*m="HELLO";txDone=false;esp_now_send(HUB_MAC,(const uint8_t*)m,5);unsigned long t0=millis();while(!txDone&&millis()-t0<200)delay(1);Serial.println(txDone&&txOk?"DELIVERED":"FAILED");delay(1000);}' } } },
  ],
  real: {
    title: 'FAILED, then DELIVERED', item: 'Repeats M-08 with the protocol\'s HelloMsg; feeds K-10 later',
    tools: ['XIAO on USB (COM3)', 'LILYGO running the given HELLO printer, on its battery with the power switch ON'],
    actions: [
      'Switch the LILYGO off. Upload to the XIAO and watch FAILED lines.',
      'Switch the LILYGO on: within a second or two, DELIVERED.',
    ],
    expect: [{ what: 'Hub off / on', value: 'FAILED / DELIVERED', label: 'M', source: 'M-08, your April run' }],
    record: [{ id: 'hello_ok', label: 'Hub printed "HELLO from node 1" (yes/no)' }],
  },
});

/* ------------------------------------------------------------------ chapter 4 bench */
const CORNER_PARTS = [
  { id: 'hub', type: 'lilygo', board: 'hub', label: 'LILYGO (battery)', x: 30, y: 300 },
  { id: 'f1', type: 'fuse', label: 'F1 2 A', props: { amps: 2 }, x: 300, y: 470 },
  { id: 'r_feed', type: 'resistor', label: '100 Ω', props: { ohms: 100 }, x: 300, y: 70 },
  { id: 'c_feed', type: 'cap', label: '47 µF', props: { polarized: true, uf: 47 }, x: 300, y: 170 },
  { id: 'pir1', type: 'hcsr501', label: 'HC-SR501', x: 40, y: 40 },
  { id: 'sw1', type: 'tps22918', label: 'TPS22918', x: 470, y: 330 },
  { id: 'd1', type: 'bat54c', label: 'BAT54C', x: 470, y: 180 },
  { id: 'r_on', type: 'resistor', label: '470 kΩ', props: { ohms: 470000 }, x: 640, y: 300 },
  { id: 'r_sig', type: 'resistor', label: '10 kΩ', props: { ohms: 10000 }, x: 470, y: 60 },
  { id: 'node1', type: 'xiao', board: 'node1', label: 'XIAO node 1', x: 720, y: 60 },
];
const CORNER_LOCKED = [
  ['hub.VBAT', 'f1.1'], ['f1.2', 'r_feed.1'], ['r_feed.2', 'pir1.VCC'], ['c_feed.+', 'pir1.VCC'], ['c_feed.-', 'hub.GND'],
  ['pir1.GND', 'hub.GND'], ['sw1.GND', 'hub.GND'], ['r_on.2', 'hub.GND'],
].map(([a, b]) => ({ a, b }));
const CORNER_WIRES = [
  ['f1.2', 'sw1.VIN'], ['sw1.VOUT', 'node1.BAT+'], ['sw1.QOD', 'sw1.VOUT'], ['pir1.OUT', 'd1.A1'], ['node1.D3', 'd1.A2'],
  ['d1.K', 'sw1.ON'], ['r_on.1', 'sw1.ON'], ['pir1.OUT', 'r_sig.1'], ['r_sig.2', 'node1.D0'], ['node1.BAT-', 'hub.GND'],
];
const HUB_SLEEPER = { target: 'hub', board: 'lilygo', main: 'HubAsleep.ino', files: { 'HubAsleep.ino': '// Given: the hub just sleeps (it only supplies power in this level)\n#include <esp_sleep.h>\nvoid setup() { esp_deep_sleep_start(); }\nvoid loop() {}\n' } };
const CORNER_SCENE = (o) => Object.assign({
  boards: [{ id: 'hub', model: 'lilygo', label: 'LILYGO hub', power: 'circuit' }, { id: 'node1', model: 'xiao', label: 'XIAO node 1', power: 'circuit' }],
  battery: { soc: 0.85 }, speed: 10,
  pirs: [{ id: 'pir1', x: 0, y: 0, facing: 0, sens: 0.5, delayS: 5, mode: 'L' }],
}, o);
const nodeSpans = (R, i) => H.powerSpans(R, 'node1', i);

/* ------------------------------------------------------------------ 4.1 */
Game.levels.push({
  id: 'c4-corner', chapter: 4, title: 'Wire one corner',
  story: 'D-04: "Nothing is on ever unless someone triggers the PIR." A sleeping XIAO Sense still draws about 3 mA [DS] — 72 mAh a day. So the design cuts the camera\'s power completely, and lets the PIR switch it back on. This is next-steps item 11 on the virtual bench.',
  concepts: [
    { term: 'Load switch (TPS22918)', html: 'An electronic on/off switch for power. Current flows from <b>VIN</b> to <b>VOUT</b> while the <b>ON</b> pin is HIGH. <b>QOD</b> tied to VOUT drains VOUT when it switches off, so the node powers down cleanly [DS]. (Its CT pin sets how fast it turns on; the design puts 1 nF there.)' },
    { term: 'Diode, anode and cathode', html: 'A one-way valve for current: it flows from the <b>anode (A)</b> to the <b>cathode (K)</b>, the end marked with a line. The BAT54C holds two diodes with a shared cathode, so either A1 <b>or</b> A2 can pull K high — a "diode-OR".' },
    { term: 'Pull-down resistor', html: 'A high-value resistor (470 kΩ) from a pin to GND. When nothing drives the pin, it settles at LOW instead of floating. TI says the ON pin must not float [DS].' },
    { term: 'HOLD', html: 'XIAO D3 (GPIO4), fed into the second diode. Once the node has booted it holds its own power on, even after the PIR\'s pulse ends.' },
    { term: 'Fuse', html: 'A thin link that burns open when too much current flows, so a short circuit cannot overheat wires. F1, about 2 A [E], sits where the riser leaves the hub (L-8).' },
  ],
  task: 'The supply, grounds and PIR filter are already wired (grey). Add the switch: F1 → TPS22918 VIN, VOUT → XIAO <b>BAT+</b>, QOD → VOUT, PIR OUT and XIAO D3 into the BAT54C\'s two anodes, its cathode → ON, the 470 kΩ from ON to ground, PIR OUT → 10 kΩ → XIAO D0, and the XIAO\'s ground (BAT−) → LILYGO GND. The node runs a 15 s stand-in event. ' + 'The PIR warms up for a minute first.',
  sketches: [{ id: 'main', name: 'CornerTest', target: 'node1', board: 'xiao', main: 'CornerTest.ino', files: { 'CornerTest.ino':
`// CornerTest — given: hold power, pretend to work for 15 s, let go
#include <esp_sleep.h>

#define PIR_PIN   1   // D0, through 10 kΩ from PIR OUT
#define HOLD_PIN  4   // D3, into the BAT54C

void setup() {
  pinMode(HOLD_PIN, OUTPUT);
  digitalWrite(HOLD_PIN, HIGH);          // keep our own power on, first thing
  pinMode(PIR_PIN, INPUT);
  Serial.begin(115200);
  Serial.printf("Node awake, PIR=%d\\n", digitalRead(PIR_PIN));
  delay(15000);                          // stand-in for an event
  Serial.println("Done: releasing HOLD");
  digitalWrite(HOLD_PIN, LOW);           // power is cut here (if the PIR is low)
  delay(500);
  esp_sleep_disable_wakeup_source(ESP_SLEEP_WAKEUP_ALL);
  esp_deep_sleep_start();                // if the PIR still holds us on
}

void loop() {}
` } }],
  given: [HUB_SLEEPER],
  bench: { parts: CORNER_PARTS, wires: CORNER_LOCKED },
  scene: CORNER_SCENE({ durationS: 140, actors: [{ name: 'Someone at the vines', kind: 'person', path: [[100, 6, -3], [103, 3.5, 0], [106, 6, 3]] }] }),
  objectives: [
    { id: 'safe', text: 'Nothing damaged at power-on', check: R => R.run().damage.length ? R.run().damage[0].msg : true },
    { id: 'pulldown', text: 'The ON pin has its 470 kΩ to ground', check: R => {
      const c = R.world().circuit;
      return c.connected('r_on.1', 'sw1.ON') && c.connected('r_on.2', 'hub.GND') ? true : 'ON floats whenever neither diode drives it. Wire the 470 kΩ from ON to GND (TI: do not leave ON floating [DS]).';
    } },
    { id: 'dark', text: 'Before anyone comes, the XIAO has no power at all', check: R => {
      const on95 = nodeSpans(R).some(s => s.on < 95e6 && (s.off === null || s.off > 95e6));
      return on95 ? 'At 95 s the XIAO is still powered with nobody near the post.' : true;
    } },
    { id: 'on', text: 'The PIR\'s pulse switches the XIAO on', check: R => {
      const pulse = R.world().telemetry.pirPulses.find(p => p.t > 99e6);
      if (!pulse) return 'The PIR never fired for the visitor.';
      const s = nodeSpans(R).find(x => x.on >= pulse.t - 1e5 && x.on < pulse.t + 1e6);
      if (s) return true;
      const c = R.world().circuit;
      if (c.connected('pir1.OUT', 'd1.K') || c.connected('d1.A1', 'sw1.ON') || c.connected('d1.A2', 'sw1.ON')) return 'The BAT54C is the wrong way round: current flows from the anodes (A1, A2) to the cathode (K). Inputs go to A1/A2, K goes to ON.';
      if (!c.connected('node1.BAT-', 'hub.GND')) return 'VOUT reaches BAT+, but the XIAO\'s ground is not joined to the LILYGO\'s: no return path (S-01, lesson 22).';
      if (!c.connected('sw1.VOUT', 'node1.BAT+')) return c.connected('sw1.VOUT', 'node1.5V') ? 'VOUT goes to the 5V pin. The design feeds the BAT+ pad (§5).' : 'VOUT does not reach the XIAO\'s BAT+ pad.';
      if (!c.connected('f1.2', 'sw1.VIN')) return 'The switch has no supply on VIN.';
      return 'The XIAO did not power up when the PIR fired.';
    } },
    { id: 'hold', text: 'HOLD keeps it on for the whole 15 s event', check: R => {
      const pulse = R.world().telemetry.pirPulses.find(p => p.t > 99e6);
      const s = pulse && nodeSpans(R).find(x => x.on >= pulse.t - 1e5 && x.on < pulse.t + 1e6);
      if (!s) return 'No event to check.';
      const len = (s.off === null ? R.world().now : s.off) - s.on;
      return len >= 15e6 ? true : `Powered for only ${H.fmtS(len)}: it died when the PIR pulse ended. D3 (HOLD) must reach the BAT54C's second anode.`;
    } },
    { id: 'off', text: 'When HOLD is released, the power goes off', check: R => {
      const pulse = R.world().telemetry.pirPulses.find(p => p.t > 99e6);
      const s = pulse && nodeSpans(R).find(x => x.on >= pulse.t - 1e5 && x.on < pulse.t + 1e6);
      if (!s) return 'No event to check.';
      return s.off !== null && s.off - s.on < 17.5e6 ? true : 'The XIAO stayed powered after HOLD was released.';
    } },
    { id: 'reads', text: 'The XIAO reads the PIR through the 10 kΩ on D0', check: R => {
      return R.lines('node1', 0, true).some(l => /PIR=1/.test(l)) ? true : 'The node printed PIR=0 (or nothing): wire PIR OUT → 10 kΩ → D0.';
    } },
  ],
  hints: [
    'Start with power: F1\'s free end → VIN, VOUT → BAT+, QOD → VOUT, and XIAO BAT− → LILYGO GND.',
    'Then the OR: PIR OUT → A1, XIAO D3 → A2, K → ON, and the 470 kΩ\'s free end → ON.',
    'Last, the reading: PIR OUT → the 10 kΩ, its other end → D0.',
  ],
  solution: { wires: CORNER_WIRES },
  mistakes: [
    { name: 'diode backwards', fails: 'on', wires: CORNER_WIRES.filter(w => !/d1\./.test(w.join())).concat([['pir1.OUT', 'd1.K'], ['d1.A1', 'sw1.ON'], ['node1.D3', 'd1.A2']]) },
    { name: 'no pull-down', fails: 'pulldown', wires: CORNER_WIRES.filter(w => w[0] !== 'r_on.1') },
    { name: 'XIAO ground not joined', fails: 'on', wires: CORNER_WIRES.filter(w => w[0] !== 'node1.BAT-') },
    { name: 'HOLD not wired', fails: 'hold', wires: CORNER_WIRES.filter(w => w[0] !== 'node1.D3') },
  ],
  real: {
    title: 'One corner on the bench', item: 'Next-steps item 11 · K-04, K-05, K-06, K-21, L-1',
    warning: 'Lithium cell in the circuit. Fit the fuse before anything else, and check polarity at every new part with the multimeter before power. Never plug USB into a XIAO wired to the riser: the load switch does not block reverse current (S-07). The TPS22918, BAT54C and passives are not on hand yet (§2).',
    tools: ['Multimeter', 'TPS22918 on a breakout board (it is a tiny SOT-23 part)', 'BAT54C', '470 kΩ, 10 kΩ, 100 Ω, 22–47 µF', 'Fuse about 2 A [E]'],
    actions: [
      'Build it on a breadboard exactly as here, cell out of the holder.',
      'Continuity check, unpowered: each wire, and no beep between VBAT and GND.',
      'Insert the cell, power switch ON. Measure: VOUT to GND with nobody moving — expect about 0 V.',
      'Wave at the PIR: VOUT should jump to battery voltage, the node runs, then VOUT falls back.',
      'Measure the time from the PIR going HIGH to HOLD going HIGH, if you have a way to (K-05).',
    ],
    expect: [{ what: 'VOUT at rest', value: '≈ 0 V', label: 'E', source: 'switch off, QOD discharges VOUT [DS]' }, { what: 'VOUT during an event', value: 'battery voltage, minus a little', label: 'E', source: 'switch on-resistance [DS]' }],
    record: [{ id: 'vout_rest', label: 'VOUT at rest', unit: 'V' }, { id: 'vout_on', label: 'VOUT during the event', unit: 'V' }],
  },
});

/* ------------------------------------------------------------------ 4.2 */
const LOCKED_CORNER = CORNER_LOCKED.concat(CORNER_WIRES.map(([a, b]) => ({ a, b })));
const WORKER = { name: 'Someone pruning, 2 minutes', kind: 'person', path: (() => { const p = []; for (let t = 70; t <= 190; t += 4) p.push([t, 3 + ((t / 4) % 2), ((t / 4) % 3) - 1]); return p; })() };
Game.levels.push({
  id: 'c4-hold', chapter: 4, title: 'HOLD on, let go',
  story: 'Now the firmware side of the corner. The node must grab HOLD before anything slow, finish its event, and let go — and requirement 4 says it must manage that even when the PIR stays HIGH for minutes.',
  concepts: [
    { term: 'Boot-to-HOLD time', html: 'From power-on until your code drives HOLD high. If the PIR pulse ended first, the power would vanish mid-boot. Set HOLD as the very first lines of setup(), before the serial wait (§5, K-05).' },
    { term: 'Requirement 4', html: 'A camera node can always switch itself off, even if its PIR output stays HIGH (K-04). When OUT holds ON, the node cannot cut its own power — so it releases HOLD and goes into deep sleep with no wake source until OUT falls.' },
    { term: 'gpio_hold_en()', html: 'Freezes a pin\'s level through deep sleep. Useful on the hub; wrong for HOLD: "HOLD is never held through deep sleep" (§5).' },
  ],
  task: 'Write the node: HOLD (GPIO4) HIGH first, then the bounded serial wait, then <code>delay(WORK_MS)</code> as a stand-in event, print <code>done</code>, release HOLD, and go into deep sleep with every wake source disabled. Run 2 puts the PIR in repeat mode (jumper H) with someone pruning for two minutes.',
  sketches: [{ id: 'main', name: 'NodeHold', target: 'node1', board: 'xiao', main: 'NodeHold.ino', files: { 'NodeHold.ino':
`// NodeHold — hold our own power, work, let go (XIAO)
#include <esp_sleep.h>

#define PIR_PIN   1      // D0
#define HOLD_PIN  4      // D3
#define WORK_MS   20000  // stand-in for the camera event

void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);
  Serial.println("Node awake");

  // TODO: hold our own power on

  delay(WORK_MS);
  Serial.println("done");

  // TODO: release HOLD, then deep sleep with no wake source
}

void loop() {}
` } }],
  given: [HUB_SLEEPER],
  bench: { parts: CORNER_PARTS, wires: LOCKED_CORNER },
  scene: CORNER_SCENE({ durationS: 130, actors: [{ name: 'A walker', kind: 'person', path: [[80, 6, -3], [83, 3.5, 0], [86, 6, 3]] }] }),
  runs: [
    { label: 'Run 1 — one walker, jumper L' },
    { label: 'Run 2 — two minutes of pruning, jumper H', patch: s => { s.pirs[0].mode = 'H'; s.durationS = 230; s.actors = [WORKER]; } },
  ],
  objectives: [
    { id: 'first', text: 'HOLD goes HIGH within 0.5 s of power-on', check: R => {
      const s = nodeSpans(R, 0).find(x => x.on > 78e6);
      if (!s) return 'The node never powered up for the walker.';
      const h = R.pin('node1', 4, 0).find(p => p.t >= s.on && p.level === 1);
      if (!h) return 'HOLD (GPIO4) never went HIGH.';
      const dt = h.t - s.on;
      return dt <= 0.5e6 ? true : `HOLD went HIGH ${H.fmtS(dt)} after power-on. Set it before the serial wait (§5).`;
    } },
    { id: 'stays', text: 'Run 1: powered for the whole 20 s event', check: R => {
      const s = nodeSpans(R, 0).find(x => x.on > 78e6);
      if (!s) return 'No event.';
      const len = (s.off === null ? R.world(0).now : s.off) - s.on;
      return len >= 20e6 ? true : `Powered for only ${H.fmtS(len)}: the PIR pulse ended and nothing held the switch on.`;
    } },
    { id: 'cut', text: 'Run 1: power is cut within 3 s of "done"', check: R => {
      const s = nodeSpans(R, 0).find(x => x.on > 78e6);
      const done = R.linesT('node1', 0, true).find(l => /done/.test(l.text) && s && l.t > s.on);
      if (!s || !done) return 'The node never printed "done".';
      if (s.off === null) return R.src('main').includes('gpio_hold_en') ? 'Still powered: gpio_hold_en() keeps HOLD high through deep sleep. HOLD is never held through sleep (§5).' : 'Still powered at the end. Release HOLD (digitalWrite LOW).';
      return s.off - done.t <= 3e6 ? true : `Cut ${H.fmtS(s.off - done.t)} after "done".`;
    } },
    { id: 'stuck', text: 'Run 2: with OUT stuck HIGH, the node sleeps after its event with HOLD released', check: R => {
      const b = R.board('node1', 1);
      const done = R.linesT('node1', 1, true).find(l => /done/.test(l.text));
      if (!done) return 'No "done" in run 2.';
      const after = R.ev(null, 'node1', 1).filter(e => e.t > done.t && e.t < 175e6);
      if (!after.some(e => e.kind === 'deep-sleep')) return 'After "done" the node stayed awake (about 100 mA) while the PIR held it on. Go into deep sleep instead.';
      const holdHigh = R.pin('node1', 4, 1).filter(p => p.t > done.t).every(p => p.level === 1) && R.pin('node1', 4, 1).some(p => p.t > done.t);
      return holdHigh ? 'HOLD stayed HIGH.' : true;
    } },
    { id: 'later', text: 'Run 2: when OUT finally falls, the power is cut', check: R => {
      const spans = nodeSpans(R, 1).filter(x => x.on > 60e6);
      if (!spans.length) return 'No event in run 2.';
      const last = spans[spans.length - 1];
      return last.off !== null ? true : 'The node is still powered at the end of run 2.';
    } },
  ],
  hints: [
    'Move <code>pinMode(HOLD_PIN, OUTPUT); digitalWrite(HOLD_PIN, HIGH);</code> to the very top of setup().',
    'At the end: <code>digitalWrite(HOLD_PIN, LOW); delay(500); esp_sleep_disable_wakeup_source(ESP_SLEEP_WAKEUP_ALL); esp_deep_sleep_start();</code>',
  ],
  solution: { sketches: { main: { 'NodeHold.ino':
`#include <esp_sleep.h>

#define PIR_PIN   1      // D0
#define HOLD_PIN  4      // D3
#define WORK_MS   20000

void setup() {
  pinMode(HOLD_PIN, OUTPUT);            // first: hold our own power on
  digitalWrite(HOLD_PIN, HIGH);

  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);
  Serial.println("Node awake");

  delay(WORK_MS);
  Serial.println("done");

  digitalWrite(HOLD_PIN, LOW);          // let go: power is cut if the PIR is low
  delay(500);
  esp_sleep_disable_wakeup_source(ESP_SLEEP_WAKEUP_ALL);
  esp_deep_sleep_start();               // PIR still high: sleep until it falls
}

void loop() {}
` } } },
  mistakes: [
    { name: 'HOLD after the serial wait', fails: 'first', sketches: { main: { 'NodeHold.ino': '#include <esp_sleep.h>\nvoid setup(){Serial.begin(115200);unsigned long t0=millis();while(!Serial&&millis()-t0<1500)delay(10);pinMode(4,OUTPUT);digitalWrite(4,HIGH);delay(20000);Serial.println("done");digitalWrite(4,LOW);delay(500);esp_sleep_disable_wakeup_source(ESP_SLEEP_WAKEUP_ALL);esp_deep_sleep_start();}\nvoid loop(){}' } } },
    { name: 'never sets HOLD', fails: 'stays', sketches: { main: { 'NodeHold.ino': '#include <esp_sleep.h>\nvoid setup(){Serial.begin(115200);delay(20000);Serial.println("done");esp_sleep_disable_wakeup_source(ESP_SLEEP_WAKEUP_ALL);esp_deep_sleep_start();}\nvoid loop(){}' } } },
    { name: 'HOLD held through sleep', fails: 'cut', sketches: { main: { 'NodeHold.ino': '#include <esp_sleep.h>\n#include <driver/gpio.h>\nvoid setup(){pinMode(4,OUTPUT);digitalWrite(4,HIGH);Serial.begin(115200);delay(20000);Serial.println("done");gpio_hold_en(GPIO_NUM_4);gpio_deep_sleep_hold_en();esp_sleep_disable_wakeup_source(ESP_SLEEP_WAKEUP_ALL);esp_deep_sleep_start();}\nvoid loop(){}' } } },
    { name: 'stays awake waiting', fails: 'stuck', sketches: { main: { 'NodeHold.ino': 'void setup(){pinMode(4,OUTPUT);digitalWrite(4,HIGH);Serial.begin(115200);delay(20000);Serial.println("done");digitalWrite(4,LOW);}\nvoid loop(){delay(1000);}' } } },
  ],
  real: {
    title: 'Boot-to-HOLD, and the stuck-PIR case', item: 'Next-steps item 11 · K-04 (off-switch candidate A), K-05',
    warning: 'Same circuit as 4.1, with the cell fitted: the same polarity checks apply. Never USB into the XIAO while BAT+ is on the switch (S-07) — use the serial output only with the riser unplugged, or not at all.',
    tools: ['The corner from 4.1', 'Multimeter on VOUT'],
    actions: [
      'Upload this sketch with the XIAO off the switch (USB only), then move it back onto the switch.',
      'Walk past once: VOUT stays up about 20 s, then drops to 0 V.',
      'Set the jumper to H and keep moving in front of it for two minutes: VOUT stays up while you move, and drops after you stop (plus the PIR delay).',
    ],
    expect: [{ what: 'Event length with HOLD', value: '≈ 20 s', label: 'E', source: 'WORK_MS in this sketch' }],
    record: [{ id: 'cand_a', label: 'Candidate A (L mode + time limit) works (yes/no)' }],
  },
});

/* ------------------------------------------------------------------ 4.3 (solder) */
Game.levels.push({
  id: 'c4-solder', chapter: 4, title: 'Solder the corner', kind: 'solder',
  story: 'Loose wires caused a failure before the April run (M-07, lesson 10). For the post everything is soldered. Practise each joint here, then take the map to the bench.',
  concepts: [
    { term: 'Soldering iron', html: 'A hot tip (about 330–370 °C for leaded solder [E]) that melts solder so it flows onto a pad and a wire together. Heat the <b>joint</b>, not the solder.' },
    { term: 'Flux and tinning', html: 'Flux, inside the solder wire, cleans the metal so solder can wet it. "Tinning" is coating the stripped wire end with solder first, so it joins in a second.' },
    { term: 'Good joint', html: 'Shiny, smooth, a low cone hugging the wire. A dull ball sitting on top is a <b>cold joint</b> (not enough heat); a blob that touches the next pad is a <b>bridge</b>.' },
    { term: 'Wire gauge (AWG)', html: 'A wire\'s thickness: the smaller the number, the thicker. 20 AWG for the 1.5 m riser\'s power and ground (L-1); thin 26 AWG is enough for a few centimetres of signal [E].' },
  ],
  task: 'Make the eight joints of one camera node: the XIAO\'s battery pads and three signal pins, and the PIR\'s three pins. For each: pick the right pad, heat it, feed solder, take the solder away, then the iron. Every joint must come out good.',
  solder: {
    joints: [
      { id: 'xbatp', board: 'xiao', pad: 'BAT+', side: 'back', wire: 'red', awg: 26, to: 'TPS22918 VOUT', why: 'Switched supply into the battery pads' },
      { id: 'xbatn', board: 'xiao', pad: 'BAT-', side: 'back', wire: 'black', awg: 26, to: 'Ground (riser GND)', why: 'Return path; this pad is the XIAO\'s ground' },
      { id: 'xd0', board: 'xiao', pad: 'D0', side: 'front', wire: 'yellow', awg: 26, to: '10 kΩ → PIR OUT', why: 'Reads the PIR (GPIO1)' },
      { id: 'xd3', board: 'xiao', pad: 'D3', side: 'front', wire: 'blue', awg: 26, to: 'BAT54C A2', why: 'HOLD (GPIO4)' },
      { id: 'xd4', board: 'xiao', pad: 'D4', side: 'front', wire: 'green', awg: 26, to: 'Diode → WAKE line', why: 'WAKE (GPIO5)' },
      { id: 'pvcc', board: 'pir', pad: 'VCC', side: 'front', wire: 'red', awg: 26, to: '100 Ω + 47 µF filter', why: 'PIR supply' },
      { id: 'pout', board: 'pir', pad: 'OUT', side: 'front', wire: 'yellow', awg: 26, to: 'BAT54C A1 and the 10 kΩ', why: 'Motion signal' },
      { id: 'pgnd', board: 'pir', pad: 'GND', side: 'front', wire: 'black', awg: 26, to: 'Ground', why: 'PIR return' },
    ],
  },
  objectives: [
    { id: 'all', text: 'All eight joints are good', check: R => { const s = (R.player.props.solder || {}); const good = Object.values(s).filter(j => j.grade === 'good').length; return good >= 8 ? true : `${good} of 8 joints are good.`; } },
  ],
  hints: ['Hold the iron on until the pad is hot (the bar enters the green band), then feed solder. Take the solder away first, then the iron.', 'Too long on the pad lifts it off the board; too short leaves a dull ball.'],
  solution: { props: { solder: Object.fromEntries(['xbatp', 'xbatn', 'xd0', 'xd3', 'xd4', 'pvcc', 'pout', 'pgnd'].map(k => [k, { grade: 'good' }])) } },
  real: {
    title: 'Solder one node', item: 'Next-steps item 16 (soldered wiring) — practise on scrap first',
    warning: 'A soldering iron is hot enough to burn skin and start a fire: use a stand, work on a heat-proof surface, and unplug it when you leave. Solder with the cell OUT of the holder and USB unplugged. Solder fumes: ventilate. Whether you own an iron is still an open question (Q6).',
    tools: ['Soldering iron with a fine tip and a stand', 'Solder wire with flux core', 'Wire strippers', 'Heat-shrink tubing', 'Multimeter (continuity)'],
    actions: [
      'Practise on scrap wire and a spare board before touching the XIAO.',
      'The BAT pads are on the back of the XIAO: negative is the one nearer the USB socket [DS, Seeed]. Check with the multimeter against the board\'s GND pin before soldering.',
      'The pin order along the XIAO\'s edges in the game\'s drawing is [unverified]: read the silkscreen next to each pad on your board.',
      'Keep the heatsink clear of the edge pads (§2).',
      'After each joint: continuity from the wire\'s far end to the pad, and no beep to the neighbouring pad.',
    ],
    expect: [{ what: 'Each joint', value: 'continuity to its pad, none to the neighbours', label: 'game', source: 'your multimeter' }],
    record: [{ id: 'joints_ok', label: 'Joints soldered and checked' }],
  },
});

/* ------------------------------------------------------------------ chapter 5 */
const WAKE_PARTS = [
  { id: 'hub', type: 'lilygo', board: 'hub', label: 'LILYGO (battery)', x: 40, y: 220 },
  { id: 'node1', type: 'xiao', board: 'node1', label: 'XIAO node 1', x: 690, y: 80 },
  { id: 'dw1', type: 'diode', label: 'Schottky', x: 480, y: 120 },
  { id: 'r_wpd', type: 'resistor', label: '100 kΩ', props: { ohms: 100000 }, x: 420, y: 300 },
  { id: 'r_wser', type: 'resistor', label: '10 kΩ', props: { ohms: 10000 }, x: 300, y: 180 },
];
const WAKE_WIRES = [['node1.D4', 'dw1.A'], ['dw1.K', 'r_wpd.1'], ['r_wpd.2', 'hub.GND'], ['dw1.K', 'r_wser.1'], ['r_wser.2', 'hub.IO39']];
const NODE_WAKER = { target: 'node1', board: 'xiao', main: 'NodeWaker.ino', files: { 'NodeWaker.ino':
`// Given: the node raises WAKE (D4 = GPIO5) for 4 s every 30 s, like four short events
#define WAKE_PIN 5
void setup() {
  pinMode(WAKE_PIN, OUTPUT);
  digitalWrite(WAKE_PIN, LOW);
}
void loop() {
  delay(26000);
  digitalWrite(WAKE_PIN, HIGH);
  delay(4000);
  digitalWrite(WAKE_PIN, LOW);
}
` } };
Game.levels.push({
  id: 'c5-wake', chapter: 5, title: 'The WAKE line',
  story: 'A sleeping hub cannot hear ESP-NOW (lesson 12). So every node gets a wire to the hub: WAKE. Four nodes share one hub pin through diodes, and a 100 kΩ keeps the line LOW when nobody speaks.',
  concepts: [
    { term: 'EXT1 wake', html: 'Wakes the ESP32 when selected RTC pins are HIGH: <code>esp_sleep_enable_ext1_wakeup_io(1ULL &lt;&lt; 39, ESP_EXT1_WAKEUP_ANY_HIGH)</code>. The bit mask <code>1ULL &lt;&lt; 39</code> is a 64-bit number with only bit 39 set.' },
    { term: 'GPIO39', html: 'An input-only pin on the classic ESP32, with <b>no internal pull resistors</b> [DS] — hence the external 100 kΩ. Whether it reaches a header on your LILYGO is still open (Q2, K-03).' },
    { term: 'Level trap', html: 'EXT1 is level-triggered: arm it while WAKE is still HIGH and the hub wakes again at once, forever. Wait for WAKE to fall first (bounded), as the hub firmware does.' },
    { term: 'Series resistor', html: 'The 10 kΩ between the line and GPIO39 limits current if the pin and the line ever disagree, e.g. while the hub is unpowered.' },
  ],
  task: 'Wire the WAKE line: XIAO D4 → diode anode; diode cathode → 100 kΩ to GND <b>and</b> → 10 kΩ → LILYGO IO39. Then write the hub: count EXT1 wakes in RTC memory, print <code>WAKE #N</code>, wait (max 5 s) for the line to fall, and sleep again on EXT1. The node raises WAKE four times.',
  sketches: [{ id: 'main', name: 'HubWake', target: 'hub', board: 'lilygo', main: 'HubWake.ino', files: { 'HubWake.ino':
`// HubWake — sleep until a node raises WAKE (LILYGO, COM4)
#include <esp_sleep.h>

#define WAKE_PIN 39   // input-only, no internal pulls

void setup() {
  Serial.begin(115200);
  pinMode(WAKE_PIN, INPUT);
  // TODO: count EXT1 wakes (RTC memory) and print "WAKE #N"
  // TODO: wait (max 5 s) for WAKE to go LOW
  // TODO: arm EXT1 on WAKE_PIN, any high, and sleep
}

void loop() {}
` } }],
  given: [NODE_WAKER],
  bench: { parts: WAKE_PARTS, wires: [{ a: 'node1.GND', b: 'hub.GND' }] },
  scene: { boards: [{ id: 'hub', model: 'lilygo', label: 'LILYGO hub', power: 'usb' }, { id: 'node1', model: 'xiao', label: 'XIAO node 1', power: 'charger' }], battery: { soc: 0.8 }, durationS: 130, speed: 10 },
  objectives: [
    { id: 'safe', text: 'Nothing damaged', check: R => R.run().damage.length ? R.run().damage[0].msg : true },
    { id: 'pd', text: 'The line has its 100 kΩ pull-down', check: R => {
      const c = R.world().circuit;
      if (!(c.connected('r_wpd.1', 'dw1.K') && c.connected('r_wpd.2', 'hub.GND'))) return 'Without the 100 kΩ to GND the line floats while every node is off, and the hub wakes on noise.';
      return true;
    } },
    { id: 'four', text: 'Four raises, four wakes: the last line is "WAKE #4"', check: R => {
      const ws = R.lines('hub').map(l => /WAKE #(\d+)/.exec(l)).filter(Boolean).map(m => +m[1]);
      const c = R.world().circuit;
      if (c.connected('node1.D4', 'dw1.K')) return 'The diode is backwards: anode (A) to D4, cathode (K, the striped end) to the line.';
      if (!c.connected('r_wser.2', 'hub.IO39')) return 'The line does not reach IO39 through the 10 kΩ.';
      if (!ws.length) return 'No "WAKE #N" printed.';
      const last = ws[ws.length - 1];
      if (last === 4) return true;
      if (ws.every(x => x === 1)) return 'Always WAKE #1: use RTC_DATA_ATTR for the counter.';
      return `Ended at WAKE #${last}.` + (last > 4 ? ' Extra wakes: is the line floating, or did you arm EXT1 while it was still HIGH?' : '');
    } },
    { id: 'trap', text: 'No wake loop while WAKE is HIGH', check: R => {
      const wakes = R.ev('wake', 'hub').length;
      return wakes <= 5 ? true : `${wakes} wakes for 4 raises: wait for the line to fall before arming EXT1.`;
    } },
  ],
  hints: [
    '<code>RTC_DATA_ATTR int wakes = 0;</code> and <code>if (esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_EXT1) { wakes++; Serial.printf("WAKE #%d\\n", wakes); }</code>',
    '<code>unsigned long t0 = millis(); while (digitalRead(WAKE_PIN) == HIGH && millis() - t0 &lt; 5000) delay(50);</code>',
    '<code>esp_sleep_enable_ext1_wakeup_io(1ULL &lt;&lt; WAKE_PIN, ESP_EXT1_WAKEUP_ANY_HIGH); esp_deep_sleep_start();</code>',
  ],
  solution: { wires: WAKE_WIRES, sketches: { main: { 'HubWake.ino':
`#include <esp_sleep.h>

#define WAKE_PIN 39   // input-only, no internal pulls

RTC_DATA_ATTR int wakes = 0;

void setup() {
  Serial.begin(115200);
  pinMode(WAKE_PIN, INPUT);
  if (esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_EXT1) {
    wakes++;
    Serial.printf("WAKE #%d\\n", wakes);
  }
  unsigned long t0 = millis();                      // the level trap
  while (digitalRead(WAKE_PIN) == HIGH && millis() - t0 < 5000) delay(50);
  esp_sleep_enable_ext1_wakeup_io(1ULL << WAKE_PIN, ESP_EXT1_WAKEUP_ANY_HIGH);
  esp_deep_sleep_start();
}

void loop() {}
` } } },
  mistakes: [
    { name: 'no pull-down', fails: 'pd', wires: WAKE_WIRES.filter(w => w[0] !== 'r_wpd.2') },
    { name: 'diode backwards', fails: 'four', wires: [['node1.D4', 'dw1.K'], ['dw1.A', 'r_wpd.1'], ['r_wpd.2', 'hub.GND'], ['dw1.A', 'r_wser.1'], ['r_wser.2', 'hub.IO39']] },
    { name: 'arms EXT1 while HIGH', fails: 'trap', sketches: { main: { 'HubWake.ino': '#include <esp_sleep.h>\nRTC_DATA_ATTR int wakes=0;\nvoid setup(){Serial.begin(115200);pinMode(39,INPUT);if(esp_sleep_get_wakeup_cause()==ESP_SLEEP_WAKEUP_EXT1){wakes++;Serial.printf("WAKE #%d\\n",wakes);}esp_sleep_enable_ext1_wakeup_io(1ULL<<39,ESP_EXT1_WAKEUP_ANY_HIGH);esp_deep_sleep_start();}\nvoid loop(){}' } } },
  ],
  real: {
    title: 'WAKE on the bench', item: 'Next-steps item 13 (hub EXT1 wake) · needs Q2 answered first',
    warning: 'First confirm that GPIO39 (sometimes labelled VN) reaches a header on your LILYGO (Q2, next-steps item 2). If it does not, the fallback is GPIO13 or 14, giving up the SD slot (§5).',
    tools: ['LILYGO and XIAO', 'One Schottky diode', '100 kΩ and 10 kΩ resistors', 'Multimeter'],
    actions: [
      'Wire as here; join the two grounds.',
      'With the node not driving WAKE: the line to GND reads about 0 V.',
      'Make the node drive WAKE HIGH: the line reads a little under 3.3 V (the diode drops some) and the hub wakes.',
    ],
    expect: [{ what: 'Line with WAKE HIGH', value: 'about 3.0 V', label: 'E', source: 'a Schottky drop of a few tenths of a volt' }],
    record: [{ id: 'gpio39', label: 'GPIO39 on a header (yes/no)' }, { id: 'wake_v', label: 'Line voltage, WAKE HIGH', unit: 'V' }],
  },
});

/* ------------------------------------------------------------------ 5.2 */
Game.levels.push({
  id: 'c5-pins', chapter: 5, title: 'Lock the doors before you sleep',
  story: 'In deep sleep the ESP32 lets go of its pins unless told otherwise. The modem\'s power key, its flight-mode line and its DTR line would be left floating — and nobody has checked what the board does with a floating PWRKEY.',
  concepts: [
    { term: 'PWRKEY, FLIGHT, DTR', html: 'Control lines from the ESP32 to the SIM7600: <b>PWRKEY</b> (GPIO4) switches it on or off with a pulse; <b>FLIGHT</b> (GPIO25) HIGH lets it register on the network; <b>DTR</b> (GPIO32) controls its sleep [DS].' },
    { term: 'gpio_hold_en()', html: 'Freezes a pin at its current level, through deep sleep too. <code>gpio_deep_sleep_hold_en()</code> extends that to all held pins during deep sleep. Undo with <code>gpio_hold_dis()</code> after waking, or the pin ignores your writes.' },
    { term: 'GPIO12', html: 'The board LED on the LILYGO and a <b>strapping pin</b>: its level at reset tells the chip how to start [DS]. Drive it LOW and isolate it with <code>rtc_gpio_isolate(GPIO_NUM_12)</code> before sleeping (§5).' },
  ],
  task: 'Wake every 10 s on the timer and print <code>Tick N</code>. Before each sleep: PWRKEY, FLIGHT and DTR LOW and held, GPIO12 LOW and isolated. After each wake, release the holds before touching those pins.',
  sketches: [{ id: 'main', name: 'HubPins', target: 'hub', board: 'lilygo', main: 'HubPins.ino', files: { 'HubPins.ino':
`// HubPins — modem lines held through deep sleep (LILYGO, COM4)
#include <esp_sleep.h>
#include <driver/gpio.h>
#include <driver/rtc_io.h>

#define MODEM_PWRKEY  4
#define MODEM_FLIGHT 25
#define MODEM_DTR    32
#define BOARD_LED    12

RTC_DATA_ATTR int ticks = 0;

void setup() {
  // TODO: release the holds from the last sleep
  pinMode(MODEM_PWRKEY, OUTPUT);
  pinMode(MODEM_FLIGHT, OUTPUT);
  pinMode(MODEM_DTR, OUTPUT);
  pinMode(BOARD_LED, OUTPUT);
  Serial.begin(115200);
  Serial.printf("Tick %d\\n", ++ticks);

  // TODO: modem lines LOW and held; GPIO12 LOW and isolated

  esp_sleep_enable_timer_wakeup(10ULL * 1000000ULL);
  esp_deep_sleep_start();
}

void loop() {}
` } }],
  scene: { boards: [{ id: 'hub', model: 'lilygo', label: 'LILYGO hub', power: 'usb' }], modem: { sim: true }, durationS: 36, speed: 5,
    events: [{ t: 35, do: 'fn', fn: (w, b) => { const h = b.hub; w.pinSnapshot = { state: h.state, 4: h.pinDrive(4), 25: h.pinDrive(25), 32: h.pinDrive(32), iso12: h.isolated.has(12) }; } }] },
  objectives: [
    { id: 'ticks', text: 'It wakes every 10 s (Tick 1 … Tick 4)', check: R => {
      const n = R.lines('hub').filter(l => /Tick \d+/.test(l)).length;
      return n >= 4 ? true : `${n} ticks in 36 s.`;
    } },
    { id: 'held', text: 'In sleep, PWRKEY, FLIGHT and DTR stay driven LOW', check: R => {
      const s = R.world().pinSnapshot;
      if (!s || s.state !== 'sleep') return 'The hub was not asleep at the check.';
      const loose = [4, 25, 32].filter(p => s[p] !== 0);
      return loose.length ? `Floating in sleep: GPIO${loose.join(', GPIO')}. gpio_hold_en() each pin after setting it LOW, then gpio_deep_sleep_hold_en().` : true;
    } },
    { id: 'iso', text: 'GPIO12 is isolated in sleep', check: R => { const s = R.world().pinSnapshot; return s && s.iso12 ? true : 'rtc_gpio_isolate(GPIO_NUM_12) was not called before sleeping.'; } },
    { id: 'release', text: 'After a wake, the pins obey again', check: R => {
      const w = R.warnings('main') || [];
      const ign = R.world().telemetry.pins.filter(p => p.board === 'hub').length;
      return R.src('main').includes('gpio_hold_dis') ? true : 'Held pins ignore digitalWrite() until gpio_hold_dis(): release them at the top of setup().';
    } },
  ],
  hints: [
    'Before sleeping: <code>digitalWrite(MODEM_PWRKEY, LOW); gpio_hold_en((gpio_num_t)MODEM_PWRKEY);</code> — the same for FLIGHT and DTR — then <code>gpio_deep_sleep_hold_en();</code>',
    '<code>digitalWrite(BOARD_LED, LOW); rtc_gpio_isolate(GPIO_NUM_12);</code>',
    'At the top of setup(): <code>gpio_hold_dis((gpio_num_t)MODEM_PWRKEY);</code> for each pin, and <code>gpio_deep_sleep_hold_dis();</code>',
  ],
  solution: { sketches: { main: { 'HubPins.ino':
`#include <esp_sleep.h>
#include <driver/gpio.h>
#include <driver/rtc_io.h>

#define MODEM_PWRKEY  4
#define MODEM_FLIGHT 25
#define MODEM_DTR    32
#define BOARD_LED    12

RTC_DATA_ATTR int ticks = 0;
const gpio_num_t held[] = {(gpio_num_t)MODEM_PWRKEY, (gpio_num_t)MODEM_FLIGHT, (gpio_num_t)MODEM_DTR};

void setup() {
  for (gpio_num_t p : held) gpio_hold_dis(p);   // we own the pins again
  gpio_deep_sleep_hold_dis();
  pinMode(MODEM_PWRKEY, OUTPUT);
  pinMode(MODEM_FLIGHT, OUTPUT);
  pinMode(MODEM_DTR, OUTPUT);
  pinMode(BOARD_LED, OUTPUT);
  Serial.begin(115200);
  Serial.printf("Tick %d\\n", ++ticks);

  digitalWrite(MODEM_PWRKEY, LOW);              // idle level (LILYGO example; verify)
  digitalWrite(MODEM_FLIGHT, LOW);
  digitalWrite(MODEM_DTR, LOW);
  for (gpio_num_t p : held) gpio_hold_en(p);
  gpio_deep_sleep_hold_en();
  digitalWrite(BOARD_LED, LOW);
  rtc_gpio_isolate(GPIO_NUM_12);

  esp_sleep_enable_timer_wakeup(10ULL * 1000000ULL);
  esp_deep_sleep_start();
}

void loop() {}
` } } },
  mistakes: [
    { name: 'no holds', fails: 'held', sketches: { main: { 'HubPins.ino': '#include <esp_sleep.h>\n#include <driver/rtc_io.h>\nRTC_DATA_ATTR int ticks=0;\nvoid setup(){pinMode(4,OUTPUT);pinMode(25,OUTPUT);pinMode(32,OUTPUT);pinMode(12,OUTPUT);Serial.begin(115200);Serial.printf("Tick %d\\n",++ticks);digitalWrite(4,LOW);digitalWrite(25,LOW);digitalWrite(32,LOW);digitalWrite(12,LOW);rtc_gpio_isolate(GPIO_NUM_12);esp_sleep_enable_timer_wakeup(10000000ULL);esp_deep_sleep_start();}\nvoid loop(){}' } } },
  ],
  real: {
    title: 'Pins through sleep', item: 'Next-steps item 13 (pins held) · K-01 and K-02 still open',
    tools: ['LILYGO on USB', 'Multimeter'],
    actions: ['While the hub sleeps, measure GPIO25 to GND on the header if it is reachable: expect about 0 V.', 'The PWRKEY idle level is LILYGO\'s example, not yet verified on your board: next-steps item 3 checks the modem\'s behaviour.'],
    expect: [{ what: 'FLIGHT in sleep', value: '≈ 0 V', label: 'E', source: 'held LOW by this sketch' }],
    record: [{ id: 'flight_v', label: 'GPIO25 in sleep', unit: 'V' }],
  },
});

/* ------------------------------------------------------------------ 5.3 */
const CAL = +(SP.ASSUME.hubAdcRatio / 2.0).toFixed(3);
Game.levels.push({
  id: 'c5-battery', chapter: 5, title: 'A battery reading you can trust',
  story: 'Every floor in the design — no LTE below about 3.6 V, sleep-only below about 3.4 V — rests on the hub\'s battery reading. That reading goes through a divider on the board whose exact ratio is unknown (I-07). Your multimeter is the reference.',
  concepts: [
    { term: 'Voltage divider', html: 'Two resistors in series across the battery; the ADC reads the voltage at their middle, a fixed fraction of the battery\'s. Multiply back by the ratio (about 2 [E]) to get the battery voltage.' },
    { term: 'ADC', html: 'The analog-to-digital converter: it turns a pin voltage into a number. <code>analogReadMilliVolts(35)</code> gives millivolts at the pin, using the chip\'s factory calibration. It is noisy: average a few readings.' },
    { term: 'Calibration factor', html: '<code>BAT_CAL = multimeter reading ÷ firmware reading</code>, measured at the same moment. Multiply every later reading by it.' },
  ],
  task: 'Print the battery voltage as <code>Battery NNNN mV</code> every 2 s: average 16 readings of GPIO35, multiply by <code>BAT_DIVIDER</code> and <code>BAT_CAL</code>. On the <b>Bench</b> tab, put the multimeter on the LILYGO\'s <b>VBAT</b> and <b>GND</b>, compare with your printout, and set <code>BAT_CAL</code>. It must agree with the meter within 1 %.',
  sketches: [{ id: 'main', name: 'HubBattery', target: 'hub', board: 'lilygo', main: 'HubBattery.ino', files: { 'HubBattery.ino':
`// HubBattery — read the cell through the board's divider (LILYGO, COM4)
#define BAT_ADC_PIN  35
#define BAT_DIVIDER  2.0f    // [E] board divider
#define BAT_CAL      1.000f  // multimeter reading / firmware reading (I-07)

uint16_t readBatteryMv() {
  // TODO: average 16 readings of analogReadMilliVolts(BAT_ADC_PIN),
  //       then scale by BAT_DIVIDER and BAT_CAL
  return 0;
}

void setup() {
  Serial.begin(115200);
}

void loop() {
  Serial.printf("Battery %u mV\\n", readBatteryMv());
  delay(2000);
}
` } }],
  bench: { parts: [{ id: 'hub', type: 'lilygo', board: 'hub', label: 'LILYGO hub', x: 300, y: 120 }], wires: [], meterOnly: true },
  scene: { boards: [{ id: 'hub', model: 'lilygo', label: 'LILYGO hub', power: 'usb' }], battery: { soc: 0.72 }, durationS: 12 },
  objectives: [
    { id: 'reads', text: 'Prints "Battery NNNN mV" every 2 s', check: R => R.lines('hub').filter(l => /Battery \d+ mV/.test(l)).length >= 4 ? true : 'Fewer than 4 "Battery NNNN mV" lines.' },
    { id: 'cal', text: 'The reading agrees with the multimeter within 1 %', check: R => {
      const v = R.world().battery.terminalV() * 1000;
      const ls = R.lines('hub').map(l => /Battery (\d+) mV/.exec(l)).filter(Boolean).map(m => +m[1]);
      if (!ls.length) return 'No reading.';
      const avg = ls.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, ls.length);
      const err = (avg - v) / v * 100;
      return Math.abs(err) <= 1 ? true : `Firmware ${avg.toFixed(0)} mV, meter ${v.toFixed(0)} mV: ${err > 0 ? '+' : ''}${err.toFixed(1)} %. Set BAT_CAL = meter ÷ firmware reading (with BAT_CAL 1.000).`;
    } },
  ],
  hints: [
    '<code>uint32_t sum = 0; for (int i = 0; i &lt; 16; i++) sum += analogReadMilliVolts(BAT_ADC_PIN); float pin = sum / 16.0f;</code>',
    '<code>return (uint16_t)(pin * BAT_DIVIDER * BAT_CAL);</code>',
    'With BAT_CAL 1.000, read the meter (VBAT to GND) and the printout at the same time; BAT_CAL = meter mV ÷ printed mV.',
  ],
  solution: { sketches: { main: { 'HubBattery.ino':
`#define BAT_ADC_PIN  35
#define BAT_DIVIDER  2.0f
#define BAT_CAL      ${CAL.toFixed(3)}f  // meter / firmware, measured

uint16_t readBatteryMv() {
  uint32_t sum = 0;
  for (int i = 0; i < 16; i++) sum += analogReadMilliVolts(BAT_ADC_PIN);
  float pinMv = sum / 16.0f;
  return (uint16_t)(pinMv * BAT_DIVIDER * BAT_CAL);
}

void setup() {
  Serial.begin(115200);
}

void loop() {
  Serial.printf("Battery %u mV\\n", readBatteryMv());
  delay(2000);
}
` } } },
  mistakes: [
    { name: 'not calibrated', fails: 'cal', sketches: { main: { 'HubBattery.ino': '#define BAT_ADC_PIN 35\nuint16_t readBatteryMv(){uint32_t s=0;for(int i=0;i<16;i++)s+=analogReadMilliVolts(BAT_ADC_PIN);return (uint16_t)(s/16.0f*2.0f);}\nvoid setup(){Serial.begin(115200);}\nvoid loop(){Serial.printf("Battery %u mV\\n",readBatteryMv());delay(2000);}' } } },
  ],
  real: {
    title: 'Calibrate GPIO35 against your meter', item: 'Next-steps item 7 · closes I-07',
    tools: ['LILYGO with its cell, on USB', 'Multimeter on DC volts'],
    actions: [
      'Upload with BAT_CAL 1.000. Open the monitor.',
      'Meter across the cell holder\'s + and − tabs; read it at the same moment as a printed line.',
      'BAT_CAL = meter mV ÷ printed mV. Put it in the sketch and check again; then copy it into SmartPost_Hub.ino.',
      'Do it at two charge levels if you can, to see whether one factor fits both.',
    ],
    expect: [{ what: 'Error before calibration', value: 'a few percent', label: 'E', source: 'unknown divider ratio' }],
    record: [{ id: 'bat_meter', label: 'Meter reading', unit: 'mV' }, { id: 'bat_fw', label: 'Firmware reading (BAT_CAL 1.000)', unit: 'mV' }, { id: 'bat_cal', label: 'BAT_CAL' }],
  },
});
})(typeof globalThis !== 'undefined' ? globalThis : this);
