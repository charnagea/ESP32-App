/* Night Shift — chapters 6 and 7: the camera and the photo link, then the modem. */
(function (G) {
'use strict';
const SP = G.SP, Game = SP.Game, H = Game.H;

Game.chapters.push(
  { n: 6, title: 'Pictures', blurb: 'The XIAO\'s camera, PSRAM, and a photo cut into ESP-NOW-sized pieces that survive a lossy link.' },
  { n: 7, title: 'The modem', blurb: 'Talk AT to the SIM7600, switch it on and off on purpose, and post a photo over LTE.' },
);

const CAM_PINS = `// Camera pins, XIAO ESP32-S3 Sense (Seeed wiki)
#define CAM_PIN_PWDN   -1
#define CAM_PIN_RESET  -1
#define CAM_PIN_XCLK   10
#define CAM_PIN_SIOD   40
#define CAM_PIN_SIOC   39
#define CAM_PIN_Y9     48
#define CAM_PIN_Y8     11
#define CAM_PIN_Y7     12
#define CAM_PIN_Y6     14
#define CAM_PIN_Y5     16
#define CAM_PIN_Y4     18
#define CAM_PIN_Y3     17
#define CAM_PIN_Y2     15
#define CAM_PIN_VSYNC  38
#define CAM_PIN_HREF   47
#define CAM_PIN_PCLK   13`;
const INIT_CAMERA = `bool initCamera() {
  camera_config_t c = {};
  c.ledc_channel = LEDC_CHANNEL_0;
  c.ledc_timer   = LEDC_TIMER_0;
  c.pin_d0 = CAM_PIN_Y2;  c.pin_d1 = CAM_PIN_Y3;
  c.pin_d2 = CAM_PIN_Y4;  c.pin_d3 = CAM_PIN_Y5;
  c.pin_d4 = CAM_PIN_Y6;  c.pin_d5 = CAM_PIN_Y7;
  c.pin_d6 = CAM_PIN_Y8;  c.pin_d7 = CAM_PIN_Y9;
  c.pin_xclk = CAM_PIN_XCLK;   c.pin_pclk = CAM_PIN_PCLK;
  c.pin_vsync = CAM_PIN_VSYNC; c.pin_href = CAM_PIN_HREF;
  c.pin_sccb_sda = CAM_PIN_SIOD;
  c.pin_sccb_scl = CAM_PIN_SIOC;
  c.pin_pwdn = CAM_PIN_PWDN;   c.pin_reset = CAM_PIN_RESET;
  c.xclk_freq_hz = 20000000;
  c.pixel_format = PIXFORMAT_JPEG;
  c.frame_size   = FRAMESIZE_SVGA;        // 800 x 600
  c.jpeg_quality = 12;                    // 10 (best) .. 63 (smallest)
  c.fb_count     = 2;                     // two frame buffers...
  c.fb_location  = CAMERA_FB_IN_PSRAM;    // ...in PSRAM
  c.grab_mode    = CAMERA_GRAB_LATEST;
  return esp_camera_init(&c) == ESP_OK;
}`;
const VISITOR = { name: 'Someone by the post', kind: 'person', path: [[0, 2.5, 0.5], [60, 2.6, -0.4]] };

/* ------------------------------------------------------------------ 6.1 */
Game.levels.push({
  id: 'c6-camera', chapter: 6, title: 'Take a photo',
  story: 'The camera is why the post exists. One SVGA JPEG is about 25 KB [E] — more than the whole internal RAM can spare for two buffers, which is why the XIAO Sense carries 8 MB of PSRAM.',
  concepts: [
    { term: 'PSRAM', html: 'Extra RAM on a separate chip inside the module. The camera keeps its frame buffers there. In the Arduino IDE it must be switched on: <b>Tools &gt; PSRAM: OPI PSRAM</b> for the XIAO.' },
    { term: 'Frame buffer', html: '<code>esp_camera_fb_get()</code> lends you a buffer holding one JPEG (<code>fb-&gt;buf</code>, <code>fb-&gt;len</code> bytes). You must give it back with <code>esp_camera_fb_return(fb)</code>; with <code>fb_count = 2</code>, a third grab without returning waits forever, then fails.' },
    { term: 'Pointer', html: '<code>camera_fb_t *fb</code> holds the <i>address</i> of the frame-buffer record. <code>fb-&gt;len</code> reads a field through it. <code>NULL</code> (or <code>nullptr</code>) means "no frame".' },
    { term: 'Warm-up frames', html: 'The first frames after power-on come out dark while exposure settles: the node throws away two [E].' },
  ],
  task: 'The camera setup is written. Make it work: check <b>Tools &gt; PSRAM</b>, throw away two warm-up frames, then take three photos one second apart and print <code>Photo N: SIZE bytes, WxH</code> for each. Give every buffer back.',
  sketches: [{ id: 'main', name: 'CameraTest', target: 'node1', board: 'xiao', main: 'CameraTest.ino', files: { 'CameraTest.ino':
`// CameraTest — three photos (XIAO ESP32-S3 Sense, COM3)
// Tools: Board XIAO_ESP32S3 · PSRAM: ? · USB CDC On Boot: Enabled
#include "esp_camera.h"

${CAM_PINS}

${INIT_CAMERA}

void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);
  if (!initCamera()) {
    Serial.println("Camera init failed");
    return;
  }
  Serial.println("Camera ready");
  for (int i = 0; i < 3; i++) {
    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) { Serial.println("Capture failed"); continue; }
    Serial.printf("Photo %d: %u bytes, %ux%u\\n", i, (unsigned)fb->len, (unsigned)fb->width, (unsigned)fb->height);
    delay(1000);
  }
}

void loop() {}
` } }],
  scene: { boards: [{ id: 'node1', model: 'xiao', label: 'XIAO node 1', power: 'usb', face: 'cam' }], actors: [VISITOR], durationS: 20, speed: 2 },
  objectives: [
    { id: 'init', text: 'The camera starts', check: R => {
      if (R.lines('node1').some(l => /Camera ready/.test(l))) return true;
      if (R.player.tools.main.psram === false) return 'Camera init failed: the frame buffers go in PSRAM, and Tools > PSRAM is Disabled. Set it to OPI PSRAM.';
      return 'Camera init failed.';
    } },
    { id: 'three', text: 'Three photos of about 20–30 KB, 800×600', check: R => {
      const ps = R.lines('node1').map(l => /Photo (\d+): (\d+) bytes, (\d+)x(\d+)/.exec(l)).filter(Boolean);
      if (ps.length < 3) return R.lines('node1').some(l => /Capture failed/.test(l)) ? `Only ${ps.length} photo(s), then "Capture failed": with fb_count 2, every buffer must be returned with esp_camera_fb_return(fb).` : `${ps.length} photo(s).`;
      return ps.every(m => +m[3] === 800 && +m[4] === 600 && +m[2] > 12000) ? true : 'Photos are not SVGA-sized JPEGs.';
    } },
    { id: 'warm', text: 'The two dark warm-up frames are thrown away', check: R => {
      const caps = (R.world().telemetry.captures || []);
      return caps.length >= 5 ? true : `The camera took ${caps.length} frames; with two warm-up frames thrown away it should be 5.`;
    } },
  ],
  hints: [
    'Tools menu → PSRAM → OPI PSRAM.',
    'After printing: <code>esp_camera_fb_return(fb);</code>',
    'Before the loop: <code>for (int i = 0; i &lt; 2; i++) { camera_fb_t *fb = esp_camera_fb_get(); if (fb) esp_camera_fb_return(fb); }</code>',
  ],
  solution: { tools: { main: { psram: true } }, sketches: { main: { 'CameraTest.ino':
`#include "esp_camera.h"

${CAM_PINS}

${INIT_CAMERA}

void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);
  if (!initCamera()) {
    Serial.println("Camera init failed");
    return;
  }
  Serial.println("Camera ready");
  for (int i = 0; i < 2; i++) {                 // warm-up frames
    camera_fb_t *fb = esp_camera_fb_get();
    if (fb) esp_camera_fb_return(fb);
  }
  for (int i = 0; i < 3; i++) {
    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) { Serial.println("Capture failed"); continue; }
    Serial.printf("Photo %d: %u bytes, %ux%u\\n", i, (unsigned)fb->len, (unsigned)fb->width, (unsigned)fb->height);
    esp_camera_fb_return(fb);                    // always give it back
    delay(1000);
  }
}

void loop() {}
` } } },
  mistakes: [
    { name: 'PSRAM disabled', fails: 'init', tools: { main: { psram: false } } },
    { name: 'buffers never returned', fails: 'three', useSolutionCode: false, sketches: { main: { 'CameraTest.ino': null } } },
  ],
  real: {
    title: 'Your camera\'s first photo', item: 'Next-steps item 12 (camera capture) · Q8 asks which sensor you have',
    tools: ['XIAO Sense with the camera board clipped on', 'USB data cable'],
    actions: ['Tools > PSRAM: OPI PSRAM. Upload and read the sizes.', 'Look at the camera chip or its ribbon: OV2640 or OV3660? That answers part of Q8.'],
    expect: [{ what: 'SVGA JPEG at quality 12', value: 'about 25 KB', label: 'E', source: '§5 data path notes' }],
    record: [{ id: 'jpeg_kb', label: 'Photo size', unit: 'KB' }, { id: 'sensor', label: 'Camera sensor (OV2640/OV3660)' }],
  },
});
/* The "never returned" mistake is the starter itself with PSRAM switched on. */
{ const L = Game.levels[Game.levels.length - 1]; L.mistakes[1].sketches.main['CameraTest.ino'] = L.sketches[0].files['CameraTest.ino']; L.mistakes[1].tools = { main: { psram: true } }; }

/* ------------------------------------------------------------------ 6.2 */
const HUB_PHOTO_RX = `// Given: the hub receives photos, checks them and answers with an AckMsg (LILYGO)
#include <WiFi.h>
#include <esp_now.h>
#include "SmartPostProtocol.h"

static const uint8_t NODE_MAC[6] = {0x1C, 0xDB, 0xD4, 0x74, 0x3F, 0xF0};
struct RxItem { uint8_t mac[6]; uint8_t len; uint8_t data[250]; };
QueueHandle_t rxQueue;
uint8_t *photo = nullptr;
uint32_t photoLen = 0, photoCrc = 0;
uint16_t chunks = 0, got = 0;
uint8_t have[64];                       // one bit per chunk

void onDataRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  if (len <= 0 || len > 250) return;
  RxItem it;
  memcpy(it.mac, info->src_addr, 6);
  it.len = (uint8_t)len;
  memcpy(it.data, data, len);
  xQueueSend(rxQueue, &it, 0);          // never block in a callback
}

void setup() {
  Serial.begin(115200);
  photo = (uint8_t *)ps_malloc(120000);
  rxQueue = xQueueCreate(48, sizeof(RxItem));
  WiFi.mode(WIFI_STA);
  WiFi.setChannel(ESPNOW_CHANNEL);
  esp_now_init();
  esp_now_register_recv_cb(onDataRecv);
  esp_now_peer_info_t p = {};
  memcpy(p.peer_addr, NODE_MAC, 6);
  p.channel = ESPNOW_CHANNEL;
  esp_now_add_peer(&p);
}

void loop() {
  RxItem it;
  if (xQueueReceive(rxQueue, &it, pdMS_TO_TICKS(100)) != pdTRUE) return;
  uint8_t type = it.data[0];
  if (type == MSG_PHOTO_START && it.len == sizeof(PhotoStartMsg)) {
    PhotoStartMsg s;
    memcpy(&s, it.data, sizeof(s));
    photoLen = s.totalLen; photoCrc = s.crc32; chunks = s.chunkCount; got = 0;
    memset(have, 0, sizeof(have));
    if (photoLen > 120000 || chunks > 512) chunks = 0;
    Serial.printf("Photo %u: %lu bytes in %u chunks\\n", s.photoIdx, (unsigned long)photoLen, chunks);
  } else if (type == MSG_CHUNK && it.len >= CHUNK_HEADER_LEN) {
    const ChunkMsg *m = (const ChunkMsg *)it.data;
    uint16_t i = m->chunkIdx;
    if (i < chunks && !(have[i >> 3] & (1 << (i & 7)))) {
      memcpy(photo + (size_t)i * CHUNK_DATA_MAX, m->data, m->len);
      have[i >> 3] |= (1 << (i & 7));
      got++;
    }
  } else if (type == MSG_PHOTO_END && it.len == sizeof(PhotoEndMsg)) {
    const PhotoEndMsg *e = (const PhotoEndMsg *)it.data;
    bool ok = chunks > 0 && got == chunks && crc32Update(0, photo, photoLen) == photoCrc;
    Serial.printf("Photo %u: %s (%u of %u chunks)\\n", e->photoIdx, ok ? "stored, CRC ok" : "REJECTED", got, chunks);
    AckMsg a = {MSG_ACK, 1, e->photoIdx, (uint8_t)(ok ? 1 : 0)};
    esp_now_send(it.mac, (const uint8_t *)&a, sizeof(a));
  }
}
`;
const NODE_SEND_COMMON = `#include <WiFi.h>
#include <esp_now.h>
#include "esp_camera.h"
#include "SmartPostProtocol.h"

#define NODE_ID 1
static const uint8_t HUB_MAC[6] = {0xE0, 0x8C, 0xFE, 0x75, 0x9F, 0x8C};

${CAM_PINS}

volatile bool txDone = false, txOk = false;
volatile bool ackReceived = false;
volatile uint8_t ackPhotoIdx = 0, ackOk = 0;

void onDataSent(const wifi_tx_info_t *info, esp_now_send_status_t status) {
  txOk = (status == ESP_NOW_SEND_SUCCESS);
  txDone = true;
}

void onDataRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  if (len == (int)sizeof(AckMsg) && data[0] == MSG_ACK) {
    const AckMsg *a = (const AckMsg *)data;
    ackPhotoIdx = a->photoIdx;
    ackOk = a->ok;
    ackReceived = true;
  }
}

// Send one frame; retry up to 5 times; true once the hub's radio acknowledged it.
bool sendAndWait(const void *msg, size_t len) {
  for (int attempt = 0; attempt < 5; attempt++) {
    txDone = false;
    if (esp_now_send(HUB_MAC, (const uint8_t *)msg, len) == ESP_OK) {
      unsigned long t0 = millis();
      while (!txDone && millis() - t0 < 100) delay(1);
      if (txDone && txOk) return true;
    } else {
      delay(5);                       // send queue full: give it a moment
    }
  }
  return false;
}

${INIT_CAMERA}
`;
const NODE_SEND_MAIN = `void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 1500) delay(10);
  WiFi.mode(WIFI_STA);
  WiFi.setChannel(ESPNOW_CHANNEL);
  esp_now_init();
  esp_now_register_send_cb(onDataSent);
  esp_now_register_recv_cb(onDataRecv);
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, HUB_MAC, 6);
  peer.channel = ESPNOW_CHANNEL;
  esp_now_add_peer(&peer);
  if (!initCamera()) { Serial.println("Camera init failed"); return; }
  for (int i = 0; i < 2; i++) { camera_fb_t *fb = esp_camera_fb_get(); if (fb) esp_camera_fb_return(fb); }
  for (uint8_t p = 0; p < 3; p++) {
    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) continue;
    bool ok = sendPhoto(fb, p);
    if (!ok) ok = sendPhoto(fb, p);   // one resend
    Serial.printf("Photo %u: %u bytes, %s\\n", p, (unsigned)fb->len, ok ? "stored" : "LOST");
    esp_camera_fb_return(fb);
  }
}

void loop() {}
`;
const SEND_PHOTO_SOLUTION = `bool sendPhoto(const camera_fb_t *fb, uint8_t idx) {
  PhotoStartMsg s;
  s.type = MSG_PHOTO_START;
  s.nodeId = NODE_ID;
  s.eventId = 1;
  s.photoIdx = idx;
  s.totalLen = fb->len;
  s.crc32 = crc32Update(0, fb->buf, fb->len);
  s.chunkCount = (fb->len + CHUNK_DATA_MAX - 1) / CHUNK_DATA_MAX;   // round up
  if (!sendAndWait(&s, sizeof(s))) return false;

  ChunkMsg m;
  m.type = MSG_CHUNK;
  m.nodeId = NODE_ID;
  m.photoIdx = idx;
  for (uint16_t i = 0; i < s.chunkCount; i++) {
    size_t offset = (size_t)i * CHUNK_DATA_MAX;
    size_t n = fb->len - offset;
    if (n > CHUNK_DATA_MAX) n = CHUNK_DATA_MAX;
    m.chunkIdx = i;
    m.len = (uint8_t)n;
    memcpy(m.data, fb->buf + offset, n);
    if (!sendAndWait(&m, CHUNK_HEADER_LEN + n)) return false;
  }

  ackReceived = false;
  PhotoEndMsg e = {MSG_PHOTO_END, NODE_ID, idx};
  if (!sendAndWait(&e, sizeof(e))) return false;
  unsigned long t0 = millis();
  while (!ackReceived && millis() - t0 < 1500) delay(2);
  return ackReceived && ackPhotoIdx == idx && ackOk;
}
`;
Game.levels.push({
  id: 'c6-transfer', chapter: 6, title: 'Send it in pieces',
  story: 'ESP-NOW carries at most 250 bytes a frame [DS]; a photo is about a hundred times that. So the node cuts it into numbered chunks with a checksum, and the hub says "got it" only when the checksum matches. In the post the link runs about 1.5 m through steel (K-10): the game drops 5 % of frames.',
  concepts: [
    { term: 'Chunk', html: 'One piece of the photo: up to <code>CHUNK_DATA_MAX</code> (200) bytes plus a small header with the chunk\'s number, so the hub can put the pieces back in order.' },
    { term: 'CRC-32', html: 'A 32-bit checksum of all the bytes. Change one bit and it changes. <code>crc32Update(0, fb-&gt;buf, fb-&gt;len)</code> from the protocol header computes it; the hub recomputes it on arrival.' },
    { term: 'ACK', html: 'Acknowledgement. Two kinds here: the radio\'s own (the send callback says the hub\'s radio got the frame) and the application\'s (<code>AckMsg</code>: the whole photo arrived intact).' },
    { term: 'Integer rounding', html: '<code>(len + 199) / 200</code> divides and rounds <i>up</i>: a 25,001-byte photo needs 126 chunks, not 125.' },
  ],
  task: 'Write <code>sendPhoto(fb, idx)</code>: a <code>PhotoStartMsg</code> with the length, CRC and chunk count; then every chunk through <code>sendAndWait()</code>; then a <code>PhotoEndMsg</code>; then wait up to 1.5 s for the hub\'s <code>AckMsg</code> and return whether it said ok. Three photos must arrive intact.',
  sketches: [{ id: 'main', name: 'NodeSend', target: 'node1', board: 'xiao', main: 'NodeSend.ino', readonly: ['SmartPostProtocol.h'], files: {
    'NodeSend.ino': NODE_SEND_COMMON + `
// Send one photo: PHOTO_START, the chunks, PHOTO_END, then wait for the hub's AckMsg.
bool sendPhoto(const camera_fb_t *fb, uint8_t idx) {
  // TODO
  return false;
}

` + NODE_SEND_MAIN, 'SmartPostProtocol.h': Game.PROTOCOL_H } }],
  given: [{ target: 'hub', board: 'lilygo', main: 'HubPhotos.ino', files: { 'HubPhotos.ino': HUB_PHOTO_RX, 'SmartPostProtocol.h': Game.PROTOCOL_H } }],
  scene: { boards: [{ id: 'node1', model: 'xiao', label: 'XIAO node 1', power: 'usb', face: 'cam' }, { id: 'hub', model: 'lilygo', label: 'LILYGO hub', power: 'charger' }], actors: [VISITOR], loss: 0.05, durationS: 40, speed: 2 },
  objectives: [
    { id: 'intact', text: 'The hub stores three photos with a matching CRC', check: R => {
      const ok = R.lines('hub', 0, true).filter(l => /stored, CRC ok/.test(l)).length;
      const bad = R.lines('hub', 0, true).filter(l => /REJECTED/.test(l));
      if (ok >= 3) return true;
      return bad.length ? `${ok} stored; rejected: ${bad[0]}. Missing chunks or a wrong CRC.` : `${ok} of 3 photos stored.`;
    } },
    { id: 'node', text: 'The node knows each photo arrived (it waited for the AckMsg)', check: R => {
      const n = R.lines('node1').filter(l => /Photo \d+: \d+ bytes, stored/.test(l)).length;
      return n >= 3 ? true : `The node reported ${n} of 3 as stored.`;
    } },
    { id: 'lossy', text: 'It worked although frames were lost in the air', check: R => {
      const lost = R.world().telemetry.frames.filter(f => !f.ok && /air/.test(f.why)).length;
      return lost > 0 ? true : 'No frame was lost this time — run again.';
    } },
  ],
  hints: [
    'Fill a <code>PhotoStartMsg s;</code> field by field; <code>s.chunkCount = (fb-&gt;len + CHUNK_DATA_MAX - 1) / CHUNK_DATA_MAX;</code>',
    'For chunk i: <code>offset = i * CHUNK_DATA_MAX</code>, <code>n = min(CHUNK_DATA_MAX, fb-&gt;len - offset)</code>, <code>memcpy(m.data, fb-&gt;buf + offset, n)</code>, and send <code>CHUNK_HEADER_LEN + n</code> bytes.',
    'Set <code>ackReceived = false</code> <i>before</i> sending PHOTO_END, then wait with a time limit.',
  ],
  solution: { tools: { main: { psram: true } }, sketches: { main: { 'NodeSend.ino': NODE_SEND_COMMON + '\n' + SEND_PHOTO_SOLUTION + '\n' + NODE_SEND_MAIN } } },
  mistakes: [
    { name: 'fire and forget', fails: 'intact', sketches: { main: { 'NodeSend.ino': NODE_SEND_COMMON + '\n' + SEND_PHOTO_SOLUTION.replace(/if \(!sendAndWait\(&m, CHUNK_HEADER_LEN \+ n\)\) return false;/, 'esp_now_send(HUB_MAC, (const uint8_t *)&m, CHUNK_HEADER_LEN + n);') + '\n' + NODE_SEND_MAIN } } },
    { name: 'chunk count rounded down', fails: 'intact', sketches: { main: { 'NodeSend.ino': NODE_SEND_COMMON + '\n' + SEND_PHOTO_SOLUTION.replace('(fb->len + CHUNK_DATA_MAX - 1) / CHUNK_DATA_MAX', 'fb->len / CHUNK_DATA_MAX') + '\n' + NODE_SEND_MAIN } } },
  ],
  real: {
    title: 'Photos across the bench', item: 'Next-steps item 12 · K-10 (delivery over about 1.5 m in the post)',
    tools: ['XIAO Sense (COM3) and LILYGO (COM4)', 'Both serial monitors'],
    actions: [
      'Upload the hub receiver, then the node. Count how many photos need the resend.',
      'Repeat with the boards 1.5 m apart, and later inside the steel post, and note the losses (K-10).',
    ],
    expect: [{ what: 'Frames lost in the post', value: 'unknown', label: 'E', source: 'the game assumes 5 %; nobody has measured it (K-10)' }],
    record: [{ id: 'resends', label: 'Photos that needed a resend, out of 3' }],
  },
});

/* ------------------------------------------------------------------ chapter 7 shared code */
const MODEM_PINS = `#define MODEM_TX_PIN   27   // ESP32 TX -> modem RX
#define MODEM_RX_PIN   26   // ESP32 RX <- modem TX
#define MODEM_PWRKEY    4
#define MODEM_FLIGHT   25   // HIGH = allowed to register
#define MODEM_DTR      32
#define MODEM_STATUS   34   // input-only; polarity still to learn (K-01)`;
const AT_CORE = `HardwareSerial SerialAT(1);
String atBuf;

bool waitFor(const char *expect, uint32_t timeoutMs) {
  atBuf = "";
  unsigned long t0 = millis();
  while (millis() - t0 < timeoutMs) {
    while (SerialAT.available()) {
      atBuf += (char)SerialAT.read();
      if (atBuf.length() > 1024) atBuf.remove(0, 512);
      if (atBuf.indexOf(expect) >= 0) return true;
      if (atBuf.indexOf("ERROR") >= 0) return false;
    }
    delay(2);
  }
  return false;
}

bool at(const char *cmd, const char *expect, uint32_t timeoutMs) {
  while (SerialAT.available()) SerialAT.read();      // drop old bytes
  SerialAT.print("AT");
  SerialAT.print(cmd);
  SerialAT.print("\\r\\n");
  bool ok = waitFor(expect, timeoutMs);
  Serial.printf("AT%s -> %s\\n", cmd, ok ? "ok" : "FAIL");
  return ok;
}

bool at(const char *cmd) { return at(cmd, "OK", 1000); }

bool modemResponds() {
  for (int i = 0; i < 3; i++) if (at("", "OK", 400)) return true;
  return false;
}`;
const POWER_SOL = `void pwrkeyPulse(uint32_t ms) {
  digitalWrite(MODEM_PWRKEY, HIGH);    // the board inverts it (LILYGO example): verify
  delay(ms);
  digitalWrite(MODEM_PWRKEY, LOW);
}

bool modemPowerOn() {
  digitalWrite(MODEM_DTR, LOW);
  digitalWrite(MODEM_FLIGHT, HIGH);
  SerialAT.begin(115200, SERIAL_8N1, MODEM_RX_PIN, MODEM_TX_PIN);
  if (modemResponds()) return true;    // already on
  pwrkeyPulse(500);                    // >= 100 ms [DS]
  unsigned long t0 = millis();
  while (millis() - t0 < 25000) {      // UART ready after 13-14 s [DS]
    if (at("", "OK", 500)) {
      Serial.printf("Modem up after %lu ms, STATUS=%d\\n", millis() - t0, digitalRead(MODEM_STATUS));
      return true;
    }
    delay(500);
  }
  return false;
}

void modemPowerOff() {
  if (!at("+CPOF", "OK", 9000)) pwrkeyPulse(2600);   // AT first, the key as a fallback
  unsigned long t0 = millis();
  while (millis() - t0 < 20000 && modemResponds()) delay(1000);
  digitalWrite(MODEM_FLIGHT, LOW);
  Serial.printf("Modem off, STATUS=%d\\n", digitalRead(MODEM_STATUS));
  SerialAT.end();
}`;
const HUB_USB = { id: 'hub', model: 'lilygo', label: 'LILYGO hub', power: 'usb' };
const modemOnEver = R => (R.world().modem.history || []).some(h => h.s === 'on' || h.s === 'booting');

/* ------------------------------------------------------------------ 7.1 */
Game.levels.push({
  id: 'c7-at', chapter: 7, title: 'Talk AT',
  story: 'The SIM7600 inside the LILYGO is a computer of its own. The ESP32 talks to it over a serial line with text commands that start with "AT". First, a sketch that passes your typing straight through, so you can talk to the modem yourself.',
  concepts: [
    { term: 'UART', html: 'A two-wire serial link: TX (transmit) of one side goes to RX (receive) of the other. On the LILYGO the ESP32 sends on GPIO27 and receives on GPIO26 [DS]. <code>HardwareSerial SerialAT(1)</code> is the ESP32\'s second UART.' },
    { term: 'AT command', html: 'Plain text ending with a carriage return: <code>AT</code> → <code>OK</code>. <code>AT+CPIN?</code> asks about the SIM, <code>AT+CSQ</code> the signal, <code>AT+CPSI?</code> the serving cell, <code>AT+CPOF</code> powers the modem down [DS].' },
    { term: 'PWRKEY', html: 'The modem\'s power button. A press of at least 100 ms starts it; holding at least 2.5 s stops it [DS]. On this board the ESP32 drives it through a transistor that inverts it — HIGH from GPIO4 presses the key, per LILYGO\'s example; unverified on yours.' },
    { term: 'Line ending', html: 'The serial monitor adds characters when you press Enter. The modem acts on a <b>carriage return</b>: choose "Both NL &amp; CR" (or "Carriage return") in the monitor.' },
  ],
  task: 'Press PWRKEY (GPIO4 HIGH for 500 ms), start <code>SerialAT</code> at 115200 on RX 26 / TX 27, and in <code>loop()</code> copy every byte from <code>Serial</code> to <code>SerialAT</code> and back. Upload, wait about 14 s for <code>RDY</code>, set the monitor\'s line ending to <b>Both NL &amp; CR</b>, and type: <code>AT</code>, <code>AT+CPIN?</code>, <code>AT+CSQ</code>, <code>AT+CPSI?</code>, and finally <code>AT+CPOF</code>.',
  sketches: [{ id: 'main', name: 'ModemTerminal', target: 'hub', board: 'lilygo', main: 'ModemTerminal.ino', files: { 'ModemTerminal.ino':
`// ModemTerminal — your keyboard, straight to the SIM7600 (LILYGO, COM4)
${MODEM_PINS}

HardwareSerial SerialAT(1);

void setup() {
  Serial.begin(115200);
  pinMode(MODEM_PWRKEY, OUTPUT);
  pinMode(MODEM_FLIGHT, OUTPUT);
  pinMode(MODEM_STATUS, INPUT);
  digitalWrite(MODEM_FLIGHT, HIGH);     // allowed to register
  // TODO: press PWRKEY for 500 ms
  // TODO: start SerialAT at 115200, 8N1, on MODEM_RX_PIN / MODEM_TX_PIN
  Serial.println("Modem starting: wait for RDY (about 14 s), then type AT");
}

void loop() {
  // TODO: Serial -> SerialAT, and SerialAT -> Serial
}
` } }],
  scene: { boards: [HUB_USB], modem: { sim: true, signal: 24 }, durationS: 120, speed: 1,
    events: [
      { t: 16, do: 'type', board: 'hub', text: 'AT\r\n', testOnly: true }, { t: 18, do: 'type', board: 'hub', text: 'AT+CPIN?\r\n', testOnly: true },
      { t: 26, do: 'type', board: 'hub', text: 'AT+CSQ\r\n', testOnly: true }, { t: 28, do: 'type', board: 'hub', text: 'AT+CPSI?\r\n', testOnly: true },
      { t: 31, do: 'type', board: 'hub', text: 'AT+CPOF\r\n', testOnly: true },
    ] },
  objectives: [
    { id: 'boots', text: 'The modem starts (RDY)', check: R => {
      if (modemOnEver(R)) return true;
      const p = H.toggles(R, 'hub', 4);
      if (!p.length) return 'PWRKEY (GPIO4) never moved. Is it an OUTPUT, pulsed HIGH then LOW?';
      return 'PWRKEY moved, but not long enough: at least 100 ms [DS], 500 ms is the usual.';
    } },
    { id: 'ok', text: 'You typed AT and the modem answered OK', check: R => {
      const cmds = R.world().telemetry.at.map(a => a.cmd.toUpperCase());
      if (!cmds.includes('AT')) {
        if (R.world().modem.lfOnly) return 'The modem received your text but no carriage return: set the monitor\'s line ending to "Both NL & CR".';
        return 'The modem never received "AT". Is SerialAT started on RX 26, TX 27 at 115200, and does loop() copy Serial → SerialAT?';
      }
      return R.lines('hub').some(l => /^OK\b/.test(l.trim())) ? true : 'The modem answered, but nothing came back to the monitor: copy SerialAT → Serial too.';
    } },
    { id: 'cell', text: 'You checked the SIM and the cell (AT+CPIN?, AT+CPSI?)', check: R => {
      const cmds = R.world().telemetry.at.map(a => a.cmd.toUpperCase());
      const miss = ['AT+CPIN?', 'AT+CPSI?'].filter(c => !cmds.includes(c));
      return miss.length ? 'Not sent yet: ' + miss.join(', ') : true;
    } },
    { id: 'off', text: 'The modem is off at the end (AT+CPOF)', check: R => R.world().modem.state === 'off' ? true : 'The modem is still on: type AT+CPOF. It costs energy every second it runs.' },
  ],
  hints: [
    '<code>digitalWrite(MODEM_PWRKEY, HIGH); delay(500); digitalWrite(MODEM_PWRKEY, LOW);</code>',
    '<code>SerialAT.begin(115200, SERIAL_8N1, MODEM_RX_PIN, MODEM_TX_PIN);</code> — receive pin first, then transmit pin.',
    'loop(): <code>while (Serial.available()) SerialAT.write(Serial.read()); while (SerialAT.available()) Serial.write(SerialAT.read());</code>',
  ],
  solution: { sketches: { main: { 'ModemTerminal.ino':
`${MODEM_PINS}

HardwareSerial SerialAT(1);

void setup() {
  Serial.begin(115200);
  pinMode(MODEM_PWRKEY, OUTPUT);
  pinMode(MODEM_FLIGHT, OUTPUT);
  pinMode(MODEM_STATUS, INPUT);
  digitalWrite(MODEM_FLIGHT, HIGH);
  digitalWrite(MODEM_PWRKEY, HIGH);     // press (inverted by the board's transistor)
  delay(500);
  digitalWrite(MODEM_PWRKEY, LOW);      // release
  SerialAT.begin(115200, SERIAL_8N1, MODEM_RX_PIN, MODEM_TX_PIN);
  Serial.println("Modem starting: wait for RDY (about 14 s), then type AT");
}

void loop() {
  while (Serial.available()) SerialAT.write(Serial.read());
  while (SerialAT.available()) Serial.write(SerialAT.read());
}
` } } },
  mistakes: [
    { name: 'PWRKEY tap too short', fails: 'boots', sketches: { main: { 'ModemTerminal.ino': 'HardwareSerial SerialAT(1);\nvoid setup(){Serial.begin(115200);pinMode(4,OUTPUT);pinMode(25,OUTPUT);digitalWrite(25,HIGH);digitalWrite(4,HIGH);delay(50);digitalWrite(4,LOW);SerialAT.begin(115200,SERIAL_8N1,26,27);}\nvoid loop(){while(Serial.available())SerialAT.write(Serial.read());while(SerialAT.available())Serial.write(SerialAT.read());}' } } },
    { name: 'RX and TX swapped', fails: 'ok', sketches: { main: { 'ModemTerminal.ino': 'HardwareSerial SerialAT(1);\nvoid setup(){Serial.begin(115200);pinMode(4,OUTPUT);pinMode(25,OUTPUT);digitalWrite(25,HIGH);digitalWrite(4,HIGH);delay(500);digitalWrite(4,LOW);SerialAT.begin(115200,SERIAL_8N1,27,26);}\nvoid loop(){while(Serial.available())SerialAT.write(Serial.read());while(SerialAT.available())Serial.write(SerialAT.read());}' } } },
  ],
  real: {
    title: 'Is the modem alive, and does it start by itself?', item: 'Next-steps item 3 (K-01) · item 14 needs a SIM (Q11)',
    warning: 'The modem\'s current peaks near 2 A [DS]: run it from the LILYGO with its cell fitted and charged, not from USB alone. Keep the LTE antenna connected whenever the modem is on.',
    tools: ['LILYGO on USB with its cell, power switch ON', 'SIM card, if you have one (Q11)', 'Arduino serial monitor, line ending "Both NL & CR"'],
    actions: [
      'First, before this sketch: with a plain sketch that never touches GPIO4, read STATUS (GPIO34) and try AT — does the modem start by itself? (K-01)',
      'Then this sketch: wait for RDY, type AT, AT+CPIN?, AT+CSQ, AT+CPSI? and write the answers down.',
      'Finish with AT+CPOF. Watch which LED changes when the modem goes off (the blue LED question, Q3).',
    ],
    expect: [{ what: 'Boot to UART ready', value: '13–14 s', label: 'DS', source: 'SIM7600 hardware design (REFERENCE.md)' }],
    record: [{ id: 'k01', label: 'Modem answers AT with no PWRKEY pulse (yes/no)' }, { id: 'csq', label: 'AT+CSQ answer' }, { id: 'cpsi', label: 'AT+CPSI? answer' }],
  },
});

/* ------------------------------------------------------------------ 7.2 */
Game.levels.push({
  id: 'c7-power', chapter: 7, title: 'Off means off',
  story: '"At every boot assume it may be on and shut it down" (§5). Nobody yet knows whether the modem starts by itself (K-01) — and PWRKEY is a toggle, so a blind press can switch on a modem that was off.',
  concepts: [
    { term: 'Unknown state', html: 'After a crash or a power glitch the hub reboots, but the modem may still be running. Ask first: if <code>AT</code> gets <code>OK</code>, it is on.' },
    { term: 'AT+CPOF', html: 'Asks the modem to power down cleanly [DS]. If it does not answer, holding PWRKEY for 2.5 s or more is the fallback.' },
    { term: 'Function overload', html: 'Two functions with the same name and different parameters: <code>at(cmd)</code> is shorthand for <code>at(cmd, "OK", 1000)</code>. The Arduino IDE writes its own prototypes, so overloads are safer than default arguments.' },
  ],
  task: 'Write <code>ensureModemOffAtBoot()</code>: start <code>SerialAT</code>, ask with <code>modemResponds()</code>, and only if it answers, power it off with <code>modemPowerOff()</code> (given). Never press PWRKEY blindly. The game runs it twice: modem off at boot, then modem left running.',
  sketches: [{ id: 'main', name: 'ModemOff', target: 'hub', board: 'lilygo', main: 'ModemOff.ino', files: { 'ModemOff.ino':
`// ModemOff — make sure the modem is off at every boot (LILYGO, COM4)
#include <esp_sleep.h>
${MODEM_PINS}

${AT_CORE}

${POWER_SOL}

void ensureModemOffAtBoot() {
  // TODO
}

void setup() {
  Serial.begin(115200);
  pinMode(MODEM_PWRKEY, OUTPUT);
  digitalWrite(MODEM_PWRKEY, LOW);
  pinMode(MODEM_FLIGHT, OUTPUT);
  pinMode(MODEM_DTR, OUTPUT);
  pinMode(MODEM_STATUS, INPUT);
  ensureModemOffAtBoot();
  Serial.println("Sleeping");
  esp_deep_sleep_start();
}

void loop() {}
` } }],
  scene: { boards: [HUB_USB], modem: { sim: true }, durationS: 30, speed: 2 },
  runs: [
    { label: 'Run 1 — modem off at boot' },
    { label: 'Run 2 — modem left running', patch: s => { s.modem.startOn = true; } },
  ],
  objectives: [
    { id: 'stay', text: 'Run 1: a modem that was off stays off', check: R => {
      const h = R.world(0).modem.history;
      return h.some(x => x.s === 'booting') ? 'Your code switched the modem ON: PWRKEY is a toggle. Ask with AT first and press nothing if it is silent.' : true;
    } },
    { id: 'off', text: 'Run 2: a running modem is switched off', check: R => R.world(1).modem.state === 'off' ? true : 'The modem is still running at the end of run 2.' },
    { id: 'sleep', text: 'Both runs end with the hub asleep', check: R => [0, 1].every(i => R.board('hub', i).state === 'sleep') ? true : 'The hub did not reach deep sleep in both runs.' },
  ],
  hints: [
    '<code>SerialAT.begin(115200, SERIAL_8N1, MODEM_RX_PIN, MODEM_TX_PIN);</code> then <code>if (modemResponds()) modemPowerOff(); else SerialAT.end();</code>',
  ],
  solution: { sketches: { main: { 'ModemOff.ino':
`#include <esp_sleep.h>
${MODEM_PINS}

${AT_CORE}

${POWER_SOL}

void ensureModemOffAtBoot() {
  SerialAT.begin(115200, SERIAL_8N1, MODEM_RX_PIN, MODEM_TX_PIN);
  if (modemResponds()) modemPowerOff();    // on: shut it down
  else SerialAT.end();                     // silent: leave it alone
}

void setup() {
  Serial.begin(115200);
  pinMode(MODEM_PWRKEY, OUTPUT);
  digitalWrite(MODEM_PWRKEY, LOW);
  pinMode(MODEM_FLIGHT, OUTPUT);
  pinMode(MODEM_DTR, OUTPUT);
  pinMode(MODEM_STATUS, INPUT);
  ensureModemOffAtBoot();
  Serial.println("Sleeping");
  esp_deep_sleep_start();
}

void loop() {}
` } } },
  mistakes: [
    { name: 'blind 2.6 s press', fails: 'stay', sketches: { main: { 'ModemOff.ino': '#include <esp_sleep.h>\nvoid setup(){pinMode(4,OUTPUT);digitalWrite(4,HIGH);delay(2600);digitalWrite(4,LOW);esp_deep_sleep_start();}\nvoid loop(){}' } } },
    { name: 'does nothing', fails: 'off', sketches: { main: { 'ModemOff.ino': '#include <esp_sleep.h>\nvoid setup(){esp_deep_sleep_start();}\nvoid loop(){}' } } },
  ],
  real: {
    title: 'Learn your modem\'s STATUS', item: 'Next-steps item 3 · K-01',
    tools: ['LILYGO with cell and antenna', 'Serial monitor'],
    actions: ['Run it once with the modem off and once right after leaving it on with the terminal sketch. Note the printed STATUS values: that tells you which level means "on" (K-01).'],
    expect: [{ what: 'STATUS when on / off', value: 'to be learned', label: 'E', source: 'the polarity is unverified (K-01)' }],
    record: [{ id: 'status_on', label: 'STATUS while on (0/1)' }, { id: 'status_off', label: 'STATUS while off (0/1)' }],
  },
});

/* ------------------------------------------------------------------ 7.3 */
const UPLOAD_GIVEN = `${AT_CORE}

${POWER_SOL}

bool waitRegistered(uint32_t timeoutMs) {
  unsigned long t0 = millis();
  while (millis() - t0 < timeoutMs) {
    if (at("+CEREG?", "OK", 1000) &&
        (atBuf.indexOf(",1") >= 0 || atBuf.indexOf(",5") >= 0)) return true;   // home / roaming
    delay(2000);
  }
  return false;
}`;
const UPLOAD_SOL = `bool httpBegin(const char *url, const char *contentType, size_t len) {
  at("+HTTPTERM", "OK", 2000);                       // clean up any old session
  if (!at("+HTTPINIT", "OK", 10000)) return false;
  char cmd[200];
  snprintf(cmd, sizeof(cmd), "+HTTPPARA=\\"URL\\",\\"%s\\"", url);
  if (!at(cmd)) return false;
  snprintf(cmd, sizeof(cmd), "+HTTPPARA=\\"CONTENT\\",\\"%s\\"", contentType);
  if (!at(cmd)) return false;
  snprintf(cmd, sizeof(cmd), "+HTTPDATA=%u,30", (unsigned)len);
  return at(cmd, "DOWNLOAD", 5000);
}

// Keep reading into atBuf, without clearing it, until the line that starts at 'from' ends.
bool finishLine(int from, uint32_t timeoutMs) {
  unsigned long t0 = millis();
  while (millis() - t0 < timeoutMs) {
    if (atBuf.indexOf('\\n', from) >= 0) return true;
    while (SerialAT.available()) atBuf += (char)SerialAT.read();
    delay(2);
  }
  return false;
}

int httpFinish() {
  if (!waitFor("OK", 30000)) return -1;              // body accepted
  if (!at("+HTTPACTION=1", "+HTTPACTION:", 90000)) return -1;
  int p = atBuf.indexOf("+HTTPACTION:");
  finishLine(p, 2000);
  int method = 0, status = -1, dataLen = 0;
  sscanf(atBuf.c_str() + p, "+HTTPACTION: %d,%d,%d", &method, &status, &dataLen);
  at("+HTTPTERM", "OK", 5000);
  return status;
}

bool uploadFile(const String &path) {
  File f = LittleFS.open(path, "r");
  if (!f) return false;
  bool ok = false;
  if (httpBegin(UPLOAD_URL, "image/jpeg", f.size())) {
    uint8_t buf[512];
    while (f.available()) {
      size_t n = f.read(buf, sizeof(buf));
      SerialAT.write(buf, n);
    }
    int status = httpFinish();
    ok = status >= 200 && status < 300;
    Serial.printf("Upload %s -> HTTP %d\\n", path.c_str(), status);
  }
  f.close();
  if (ok) LittleFS.remove(path);                     // delete only after success
  return ok;
}`;
const UPLOAD_MAIN = `void setup() {
  Serial.begin(115200);
  pinMode(MODEM_PWRKEY, OUTPUT);
  digitalWrite(MODEM_PWRKEY, LOW);
  pinMode(MODEM_FLIGHT, OUTPUT);
  pinMode(MODEM_DTR, OUTPUT);
  pinMode(MODEM_STATUS, INPUT);
  if (!LittleFS.begin(true)) Serial.println("LittleFS failed");
  if (!modemPowerOn()) { Serial.println("Modem did not start"); modemPowerOff(); return; }
  at("E0");                                          // no command echo
  if (at("+CPIN?", "READY", 5000) && waitRegistered(90000)) {
    at("+CGACT=1,1", "OK", 30000);                   // data on
    uploadFile(PHOTO_PATH);
  }
  modemPowerOff();
  Serial.println(LittleFS.exists(PHOTO_PATH) ? "Photo still stored" : "Photo sent and deleted");
}

void loop() {}
`;
const UPLOAD_HEAD = `// HubUpload — post one stored photo over LTE (LILYGO, COM4)
#include <LittleFS.h>
${MODEM_PINS}

#define UPLOAD_URL "http://hq.night-shift.game/upload"   // the game's server
#define PHOTO_PATH "/p/00001_1_00.jpg"
`;
Game.levels.push({
  id: 'c7-upload', chapter: 7, title: 'Post a photo',
  story: 'The photo is in the hub\'s flash. Now it has to leave the vineyard: modem on, register, HTTP POST, modem off. The game\'s server stands in for yours (UPLOAD_URL is your decision). The course\'s own first version of this code had a bug the simulator caught — see whether you make it too.',
  concepts: [
    { term: 'HTTP POST', html: 'Sending data to a web server. The SIM7600 does it with <code>AT+HTTPINIT</code>, <code>AT+HTTPPARA="URL",…</code>, <code>AT+HTTPDATA=len,timeout</code> (then the raw bytes), <code>AT+HTTPACTION=1</code>, and <code>AT+HTTPTERM</code> [DS].' },
    { term: 'Status code', html: 'The server\'s answer: 200 means OK. The modem reports it on one line: <code>+HTTPACTION: 1,200,2</code> — method, status, length.' },
    { term: 'sscanf', html: 'Reads values out of text by a pattern: <code>sscanf(line, "+HTTPACTION: %d,%d,%d", &amp;m, &amp;s, &amp;n)</code>. It needs the whole line, from the "+".' },
    { term: 'LittleFS', html: 'A small file system in the ESP32\'s flash. Files survive deep sleep and power loss. Delete a photo only after the server said 200.' },
  ],
  task: 'Write <code>httpBegin()</code>, <code>httpFinish()</code> and <code>uploadFile()</code>. Careful in <code>httpFinish()</code>: <code>at()</code> returns as soon as "+HTTPACTION:" appears, possibly before the rest of the line has arrived — and <code>waitFor()</code> starts by emptying <code>atBuf</code>.',
  sketches: [{ id: 'main', name: 'HubUpload', target: 'hub', board: 'lilygo', main: 'HubUpload.ino', files: { 'HubUpload.ino': UPLOAD_HEAD + '\n' + UPLOAD_GIVEN + `

bool httpBegin(const char *url, const char *contentType, size_t len) {
  // TODO: HTTPTERM (cleanup), HTTPINIT, HTTPPARA URL, HTTPPARA CONTENT, HTTPDATA=len,30 (wait for DOWNLOAD)
  return false;
}

int httpFinish() {
  // TODO: wait for OK, HTTPACTION=1, read the whole +HTTPACTION line, parse the status, HTTPTERM
  return -1;
}

bool uploadFile(const String &path) {
  // TODO: open, httpBegin, stream 512-byte blocks, httpFinish, delete only on 2xx
  return false;
}

` + UPLOAD_MAIN } }],
  scene: { boards: [HUB_USB], modem: { sim: true, signal: 24 }, durationS: 75, speed: 4, files: { hub: { '/p/00001_1_00.jpg': { jpeg: true } } } },
  objectives: [
    { id: 'hq', text: 'The server receives the photo intact', check: R => {
      const ups = R.world().hq.uploads;
      if (ups.some(u => u.ok)) return true;
      const req = R.world().hq.requests[0];
      if (req && req.host && req.host !== 'hq.night-shift.game') return `The request went to ${req.host}, which the game cannot reach.`;
      return ups.length ? 'A photo arrived but corrupted: send exactly f.size() bytes after DOWNLOAD.' : 'Nothing reached the server.';
    } },
    { id: 'status', text: 'The hub reads the server\'s answer: HTTP 200', check: R => {
      const l = R.lines('hub').find(x => /Upload .* -> HTTP/.test(x));
      if (!l) return 'No "Upload … -> HTTP" line.';
      return /HTTP 200/.test(l) ? true : `${l.trim()}: the photo arrived, but the status was lost. After at() finds "+HTTPACTION:", read the rest of that line without clearing atBuf.`;
    } },
    { id: 'deleted', text: 'The photo is deleted from flash after success — and only then', check: R => R.board('hub').fs.files.has('/p/00001_1_00.jpg') ? 'The photo is still stored: it would be sent again next time.' : true },
    { id: 'off', text: 'The modem is off at the end', check: R => R.world().modem.state === 'off' ? true : 'The modem is still on.' },
  ],
  hints: [
    'httpBegin is a chain of <code>at()</code> calls; build each command with <code>snprintf(cmd, sizeof(cmd), "+HTTPPARA=\\"URL\\",\\"%s\\"", url)</code>.',
    'httpFinish: after <code>at("+HTTPACTION=1", "+HTTPACTION:", 90000)</code>, find <code>int p = atBuf.indexOf("+HTTPACTION:")</code>, then keep appending bytes to atBuf until a <code>\'\\n\'</code> appears after p. Only then <code>sscanf(atBuf.c_str() + p, …)</code>.',
    'uploadFile: <code>File f = LittleFS.open(path, "r");</code> … <code>f.read(buf, sizeof(buf))</code> … <code>SerialAT.write(buf, n)</code>; <code>LittleFS.remove(path)</code> only when the status is 2xx.',
  ],
  solution: { sketches: { main: { 'HubUpload.ino': UPLOAD_HEAD + '\n' + UPLOAD_GIVEN + '\n\n' + UPLOAD_SOL + '\n\n' + UPLOAD_MAIN } } },
  mistakes: [
    { name: 'the course\'s old httpFinish', fails: 'status', sketches: { main: { 'HubUpload.ino': UPLOAD_HEAD + '\n' + UPLOAD_GIVEN + '\n\n' + UPLOAD_SOL.replace(/int p = atBuf\.indexOf\("\+HTTPACTION:"\);\n  finishLine\(p, 2000\);\n  int method = 0, status = -1, dataLen = 0;\n  sscanf\(atBuf\.c_str\(\) \+ p,/, 'waitFor("\\r\\n", 2000);\n  int method = 0, status = -1, dataLen = 0;\n  int p = atBuf.indexOf("+HTTPACTION:");\n  String line = (p >= 0) ? atBuf.substring(p) : atBuf;\n  sscanf(line.c_str(),') + '\n\n' + UPLOAD_MAIN } } },
    { name: 'wrong host', fails: 'hq', sketches: { main: { 'HubUpload.ino': (UPLOAD_HEAD + '\n' + UPLOAD_GIVEN + '\n\n' + UPLOAD_SOL + '\n\n' + UPLOAD_MAIN).replace('http://hq.night-shift.game/upload', 'http://example.invalid/upload') } } },
  ],
  real: {
    title: 'A real upload', item: 'Next-steps item 14 · needs a SIM (Q11) and your server (UPLOAD_URL)',
    warning: 'Modem bursts reach about 2 A [DS]: cell fitted and charged, antenna connected. Requirement 3: no camera node powered while the modem runs.',
    tools: ['LILYGO with SIM, cell and antenna', 'A server that accepts an HTTP POST — your decision'],
    actions: ['Set UPLOAD_URL and APN, upload, and time each phase from the serial log: boot, registration, upload, power-off (K-15).'],
    expect: [{ what: 'Modem boot to UART ready', value: '13–14 s', label: 'DS', source: 'SIM7600 hardware design' }, { what: 'One upload, total', value: 'tens of seconds', label: 'E', source: '§6 per-event budget' }],
    record: [{ id: 'reg_s', label: 'Registration time', unit: 's' }, { id: 'upload_s', label: 'Upload time for one photo', unit: 's' }],
  },
});
})(typeof globalThis !== 'undefined' ? globalThis : this);
