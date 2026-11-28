/* Night Shift — the hardware abstraction layer: virtual Arduino/ESP-IDF headers and their
   implementations. Declarations follow the real APIs of arduino-esp32 core 3.3.8 where they
   matter for your sketch (ESP-NOW callback types are the ones your own compiler accepted, M-09).
   Every implementation talks to the simulated board through vm.hw. */
(function (G) {
'use strict';
const SP = G.SP;
const T = SP.T;
const Fault = SP.Fault;

const gpioEnum = 'typedef enum { GPIO_NUM_NC = -1, ' + Array.from({ length: 49 }, (_, i) => `GPIO_NUM_${i} = ${i}`).join(', ') + ' } gpio_num_t;';

const GROUPS = [
  { name: 'core', decls: `
typedef signed char int8_t; typedef unsigned char uint8_t; typedef short int16_t; typedef unsigned short uint16_t;
typedef int int32_t; typedef unsigned int uint32_t; typedef long long int64_t; typedef unsigned long long uint64_t;
typedef unsigned int uintptr_t; typedef int intptr_t; typedef long long time_t; typedef long suseconds_t;
typedef unsigned char byte; typedef bool boolean; typedef unsigned short word;
typedef int esp_err_t; typedef unsigned int TickType_t; typedef int BaseType_t; typedef unsigned int UBaseType_t;
typedef void* QueueHandle_t;
${gpioEnum}
typedef enum { ESP_SLEEP_WAKEUP_UNDEFINED = 0, ESP_SLEEP_WAKEUP_ALL = 1, ESP_SLEEP_WAKEUP_EXT0 = 2, ESP_SLEEP_WAKEUP_EXT1 = 3, ESP_SLEEP_WAKEUP_TIMER = 4, ESP_SLEEP_WAKEUP_TOUCHPAD = 5, ESP_SLEEP_WAKEUP_ULP = 6, ESP_SLEEP_WAKEUP_GPIO = 7, ESP_SLEEP_WAKEUP_UART = 8 } esp_sleep_source_t;
typedef esp_sleep_source_t esp_sleep_wakeup_cause_t;
typedef enum { ESP_EXT1_WAKEUP_ALL_LOW = 0, ESP_EXT1_WAKEUP_ANY_HIGH = 1, ESP_EXT1_WAKEUP_ANY_LOW = 2 } esp_sleep_ext1_wakeup_mode_t;
typedef enum { ADC_0db = 0, ADC_2_5db = 1, ADC_6db = 2, ADC_11db = 3 } adc_attenuation_t;
struct timeval { time_t tv_sec; suseconds_t tv_usec; };
void pinMode(uint8_t pin, uint8_t mode);
void digitalWrite(uint8_t pin, uint8_t val);
int digitalRead(uint8_t pin);
uint16_t analogRead(uint8_t pin);
uint32_t analogReadMilliVolts(uint8_t pin);
void analogSetAttenuation(adc_attenuation_t attenuation);
void analogSetPinAttenuation(uint8_t pin, adc_attenuation_t attenuation);
void analogReadResolution(uint8_t bits);
unsigned long millis();
unsigned long micros();
void delay(uint32_t ms);
void delayMicroseconds(uint32_t us);
void yield();
long random(long a, ...);
void randomSeed(unsigned long seed);
uint32_t esp_random();
void* memcpy(void* dest, const void* src, size_t n);
void* memmove(void* dest, const void* src, size_t n);
int memcmp(const void* a, const void* b, size_t n);
void* memset(void* s, int c, size_t n);
size_t strlen(const char* s);
int strcmp(const char* a, const char* b);
int strncmp(const char* a, const char* b, size_t n);
char* strcpy(char* d, const char* s);
char* strncpy(char* d, const char* s, size_t n);
char* strcat(char* d, const char* s);
char* strstr(const char* h, const char* n);
char* strchr(const char* s, int c);
int atoi(const char* s);
long atol(const char* s);
double atof(const char* s);
int snprintf(char* buf, size_t n, const char* fmt, ...);
int sprintf(char* buf, const char* fmt, ...);
int sscanf(const char* s, const char* fmt, ...);
int printf(const char* fmt, ...);
void* malloc(size_t n);
void* calloc(size_t n, size_t size);
void free(void* p);
void abort();
void* ps_malloc(size_t n);
bool psramFound();
int gettimeofday(struct timeval* tv, void* tz);
int settimeofday(const struct timeval* tv, const void* tz);
time_t time(time_t* t);
int64_t esp_timer_get_time();
esp_sleep_wakeup_cause_t esp_sleep_get_wakeup_cause();
esp_err_t esp_sleep_enable_ext0_wakeup(gpio_num_t gpio_num, int level);
esp_err_t esp_sleep_enable_ext1_wakeup_io(uint64_t io_mask, esp_sleep_ext1_wakeup_mode_t level_mode);
esp_err_t esp_sleep_enable_ext1_wakeup(uint64_t io_mask, esp_sleep_ext1_wakeup_mode_t level_mode);
esp_err_t esp_sleep_enable_timer_wakeup(uint64_t time_in_us);
esp_err_t esp_sleep_disable_wakeup_source(esp_sleep_source_t source);
uint64_t esp_sleep_get_ext1_wakeup_status();
void esp_deep_sleep_start();
void esp_deep_sleep(uint64_t time_in_us);
esp_err_t gpio_hold_en(gpio_num_t gpio_num);
esp_err_t gpio_hold_dis(gpio_num_t gpio_num);
void gpio_deep_sleep_hold_en();
void gpio_deep_sleep_hold_dis();
QueueHandle_t xQueueCreate(UBaseType_t length, UBaseType_t itemSize);
BaseType_t xQueueSend(QueueHandle_t queue, const void* item, TickType_t ticksToWait);
BaseType_t xQueueReceive(QueueHandle_t queue, void* buffer, TickType_t ticksToWait);
UBaseType_t uxQueueMessagesWaiting(QueueHandle_t queue);
TickType_t pdMS_TO_TICKS(uint32_t ms);
void vTaskDelay(TickType_t ticks);
` },
  { name: 'wifitypes', decls: `
typedef enum { WIFI_OFF = 0, WIFI_STA = 1, WIFI_AP = 2, WIFI_AP_STA = 3 } wifi_mode_t;
typedef enum { WIFI_IF_STA = 0, WIFI_IF_AP = 1 } wifi_interface_t;
typedef enum { WIFI_SECOND_CHAN_NONE = 0, WIFI_SECOND_CHAN_ABOVE = 1, WIFI_SECOND_CHAN_BELOW = 2 } wifi_second_chan_t;
typedef enum { WIFI_POWER_19_5dBm = 78, WIFI_POWER_19dBm = 76, WIFI_POWER_18_5dBm = 74, WIFI_POWER_17dBm = 68, WIFI_POWER_15dBm = 60, WIFI_POWER_13dBm = 52, WIFI_POWER_11dBm = 44, WIFI_POWER_8_5dBm = 34, WIFI_POWER_7dBm = 28, WIFI_POWER_5dBm = 20, WIFI_POWER_2dBm = 8 } wifi_power_t;
esp_err_t esp_wifi_get_mac(wifi_interface_t ifx, uint8_t* mac);
esp_err_t esp_wifi_set_channel(uint8_t primary, wifi_second_chan_t second);
` },
  { name: 'espnowtypes', decls: `
typedef struct esp_now_peer_info { uint8_t peer_addr[6]; uint8_t lmk[16]; uint8_t channel; wifi_interface_t ifidx; bool encrypt; void* priv; } esp_now_peer_info_t;
typedef struct esp_now_recv_info { uint8_t* src_addr; uint8_t* des_addr; void* rx_ctrl; } esp_now_recv_info_t;
typedef enum { ESP_NOW_SEND_SUCCESS = 0, ESP_NOW_SEND_FAIL = 1 } esp_now_send_status_t;
typedef struct { const uint8_t* des_addr; const uint8_t* src_addr; wifi_interface_t ifidx; } wifi_tx_info_t;
` },
  { name: 'espnow', decls: `
esp_err_t esp_now_init();
esp_err_t esp_now_deinit();
esp_err_t esp_now_register_recv_cb(esp_now_recv_cb_t cb);
esp_err_t esp_now_register_send_cb(esp_now_send_cb_t cb);
esp_err_t esp_now_unregister_recv_cb();
esp_err_t esp_now_unregister_send_cb();
esp_err_t esp_now_add_peer(const esp_now_peer_info_t* peer);
esp_err_t esp_now_del_peer(const uint8_t* peer_addr);
bool esp_now_is_peer_exist(const uint8_t* peer_addr);
esp_err_t esp_now_send(const uint8_t* peer_addr, const uint8_t* data, size_t len);
`, fnptr: {} },
  { name: 'camera', decls: `
typedef enum { PIXFORMAT_RGB565, PIXFORMAT_YUV422, PIXFORMAT_YUV420, PIXFORMAT_GRAYSCALE, PIXFORMAT_JPEG, PIXFORMAT_RGB888, PIXFORMAT_RAW } pixformat_t;
typedef enum { FRAMESIZE_96X96, FRAMESIZE_QQVGA, FRAMESIZE_QCIF, FRAMESIZE_HQVGA, FRAMESIZE_240X240, FRAMESIZE_QVGA, FRAMESIZE_CIF, FRAMESIZE_HVGA, FRAMESIZE_VGA, FRAMESIZE_SVGA, FRAMESIZE_XGA, FRAMESIZE_HD, FRAMESIZE_SXGA, FRAMESIZE_UXGA } framesize_t;
typedef enum { CAMERA_GRAB_WHEN_EMPTY, CAMERA_GRAB_LATEST } camera_grab_mode_t;
typedef enum { CAMERA_FB_IN_PSRAM, CAMERA_FB_IN_DRAM } camera_fb_location_t;
typedef enum { LEDC_CHANNEL_0, LEDC_CHANNEL_1, LEDC_CHANNEL_2, LEDC_CHANNEL_3, LEDC_CHANNEL_4, LEDC_CHANNEL_5, LEDC_CHANNEL_6, LEDC_CHANNEL_7 } ledc_channel_t;
typedef enum { LEDC_TIMER_0, LEDC_TIMER_1, LEDC_TIMER_2, LEDC_TIMER_3 } ledc_timer_t;
typedef struct { int pin_pwdn; int pin_reset; int pin_xclk; int pin_sccb_sda; int pin_sccb_scl; int pin_d7; int pin_d6; int pin_d5; int pin_d4; int pin_d3; int pin_d2; int pin_d1; int pin_d0; int pin_vsync; int pin_href; int pin_pclk; int xclk_freq_hz; ledc_timer_t ledc_timer; ledc_channel_t ledc_channel; pixformat_t pixel_format; framesize_t frame_size; int jpeg_quality; size_t fb_count; camera_fb_location_t fb_location; camera_grab_mode_t grab_mode; int sccb_i2c_port; } camera_config_t;
typedef struct { uint8_t* buf; size_t len; size_t width; size_t height; pixformat_t format; struct timeval timestamp; } camera_fb_t;
esp_err_t esp_camera_init(const camera_config_t* config);
esp_err_t esp_camera_deinit();
camera_fb_t* esp_camera_fb_get();
void esp_camera_fb_return(camera_fb_t* fb);
` },
  { name: 'rtcio', decls: `
esp_err_t rtc_gpio_isolate(gpio_num_t gpio_num);
esp_err_t rtc_gpio_init(gpio_num_t gpio_num);
esp_err_t rtc_gpio_deinit(gpio_num_t gpio_num);
esp_err_t rtc_gpio_pullup_en(gpio_num_t gpio_num);
esp_err_t rtc_gpio_pullup_dis(gpio_num_t gpio_num);
esp_err_t rtc_gpio_pulldown_en(gpio_num_t gpio_num);
esp_err_t rtc_gpio_pulldown_dis(gpio_num_t gpio_num);
esp_err_t rtc_gpio_hold_en(gpio_num_t gpio_num);
esp_err_t rtc_gpio_hold_dis(gpio_num_t gpio_num);
bool rtc_gpio_is_valid_gpio(gpio_num_t gpio_num);
` },
  { name: 'prefs', decls: `` },
  { name: 'fs', decls: `` },
  { name: 'wifi', decls: `` },
];
GROUPS.find(g => g.name === 'espnow').fnptr = {
  esp_now_recv_cb_t: ['void', ['const esp_now_recv_info_t*', 'const uint8_t*', 'int']],
  esp_now_send_cb_t: ['void', ['const wifi_tx_info_t*', 'esp_now_send_status_t']],
};

const HEADER_FILES = {
  'Arduino.h': 'core', 'stdint.h': 'core', 'stddef.h': 'core', 'string.h': 'core', 'stdio.h': 'core', 'stdlib.h': 'core', 'math.h': 'core',
  'sys/time.h': 'core', 'time.h': 'core', 'esp_sleep.h': 'core', 'driver/gpio.h': 'core', 'HardwareSerial.h': 'core', 'esp_timer.h': 'core', 'esp_system.h': 'core', 'esp_err.h': 'core', 'esp_mac.h': 'core',
  'freertos/FreeRTOS.h': 'core', 'freertos/queue.h': 'core', 'freertos/task.h': 'core',
  'WiFi.h': ['wifi', 'wifitypes'], 'esp_wifi.h': 'wifitypes', 'esp_now.h': ['espnow', 'espnowtypes', 'wifitypes'],
  'esp_camera.h': 'camera', 'driver/rtc_io.h': 'rtcio', 'Preferences.h': 'prefs', 'LittleFS.h': 'fs', 'FS.h': 'fs',
};

const ERR = { ESP_OK: 0, ESP_FAIL: -1, ESP_ERR_NO_MEM: 0x101, ESP_ERR_INVALID_ARG: 0x102, ESP_ERR_INVALID_STATE: 0x103, ESP_ERR_INVALID_SIZE: 0x104, ESP_ERR_NOT_FOUND: 0x105, ESP_ERR_NOT_SUPPORTED: 0x106, ESP_ERR_TIMEOUT: 0x107,
  ESP_ERR_ESPNOW_NOT_INIT: 0x3069, ESP_ERR_ESPNOW_ARG: 0x306a, ESP_ERR_ESPNOW_NO_MEM: 0x306b, ESP_ERR_ESPNOW_FULL: 0x306c, ESP_ERR_ESPNOW_NOT_FOUND: 0x306d, ESP_ERR_ESPNOW_INTERNAL: 0x306e, ESP_ERR_ESPNOW_EXIST: 0x306f, ESP_ERR_ESPNOW_IF: 0x3070 };
SP.ERR = ERR;

const CONSTS = {
  HIGH: { value: 1 }, LOW: { value: 0 }, INPUT: { value: 0x01, type: 'uint8_t' }, OUTPUT: { value: 0x03, type: 'uint8_t' }, INPUT_PULLUP: { value: 0x05, type: 'uint8_t' }, INPUT_PULLDOWN: { value: 0x09, type: 'uint8_t' },
  DEC: { value: 10 }, HEX: { value: 16 }, OCT: { value: 8 }, BIN: { value: 2 },
  pdTRUE: { value: 1, type: 'BaseType_t' }, pdFALSE: { value: 0, type: 'BaseType_t' }, pdPASS: { value: 1, type: 'BaseType_t' }, pdFAIL: { value: 0, type: 'BaseType_t' }, portMAX_DELAY: { value: 0xffffffff, type: 'TickType_t' },
  SERIAL_8N1: { value: 0x800001c, type: 'uint32_t' },
  ESP_NOW_ETH_ALEN: { value: 6, header: 'espnow' }, ESP_NOW_MAX_DATA_LEN: { value: 250, header: 'espnow' },
};
for (const [k, v] of Object.entries(ERR)) CONSTS[k] = { value: v, type: 'esp_err_t', header: k.includes('ESPNOW') ? 'espnow' : undefined };
CONSTS.ESP_NOW_ETH_ALEN.header = 'espnow'; CONSTS.ESP_NOW_MAX_DATA_LEN.header = 'espnow';

const DEFINES = {
  NULL: '0', ARDUINO: '10607', ESP32: '1', F: '', 'F(s)': '(s)', FILE_READ: '"r"', FILE_WRITE: '"w"', FILE_APPEND: '"a"',
  'bitRead(value, bit)': '(((value) >> (bit)) & 0x01)', 'bitSet(value, bit)': '((value) |= (1UL << (bit)))', 'bitClear(value, bit)': '((value) &= ~(1UL << (bit)))',
  'bitWrite(value, bit, bitvalue)': '((bitvalue) ? bitSet(value, bit) : bitClear(value, bit))', 'bit(b)': '(1UL << (b))',
  'constrain(amt, low, high)': '((amt) < (low) ? (low) : ((amt) > (high) ? (high) : (amt)))', 'sq(x)': '((x) * (x))',
  'lowByte(w)': '((uint8_t)((w) & 0xff))', 'highByte(w)': '((uint8_t)((w) >> 8))', 'BIT(n)': '(1UL << (n))', 'BIT64(n)': '(1ULL << (n))',
};
delete DEFINES.F;

/* ---------------- helpers ---------------- */
const hw = vm => vm.hw;
function argText(vm, v, t) {
  const c = t.canon;
  if (c.k === 'class' && c.name === 'String') return v;
  if (c.k === 'ptr' || c.k === 'arr') return v === 0 ? '' : vm.mem.cstr(v);
  if (c.k === 'int' && c.size === 1 && c.signed && !c.isBool && c.name === 'char') return String.fromCharCode(v & 255);
  if (c.k === 'float') return Number(v).toFixed(2);
  if (c.k === 'class') return '[object]';
  return String(v);
}
function printText(vm, v, t, extra) {
  const c = t.canon;
  if (c.k === 'class' && c.name === 'String') return v;
  if ((c.k === 'ptr' || c.k === 'arr') && c.to && c.to.canon.k === 'int' && c.to.canon.size === 1) return v === 0 ? '' : vm.mem.cstr(v);
  if (c.k === 'ptr') return String(v >>> 0);
  if (c.k === 'int' && c.size === 1 && c.name === 'char') return String.fromCharCode(v & 255);
  if (c.k === 'float') return Number(v).toFixed(extra !== undefined ? Number(extra) : 2);
  if (extra !== undefined && (c.k === 'int' || c.k === 'enum')) {
    const base = Number(extra);
    let n = typeof v === 'bigint' ? v : BigInt(v);
    if (n < 0n && base !== 10) n = BigInt.asUintN(c.size === 8 ? 64 : 32, n);
    return n.toString(base).toUpperCase();
  }
  return String(v);
}
function fmtArgs(vals, tys) {
  return vals.map((v, i) => {
    const t = tys[i].canon;
    if (t.k === 'ptr' || t.k === 'arr') return { v, ptr: true, size: 4 };
    if (t.k === 'class' && t.name === 'String') return { v, isString: true };
    if (t.k === 'float') return { v, size: 8 };
    return { v, size: (t.k === 'enum' ? t.base.canon.size : t.size) || 4 };
  });
}
function cstr(vm, a) { if (!a) throw new Fault('LoadProhibited', 'null string pointer (address 0x00000000)'); return vm.mem.cstr(a); }
function writeCstr(vm, a, n, text) {
  const bytes = new TextEncoder().encode(text);
  if (n <= 0) return bytes.length;
  const k = Math.min(bytes.length, n - 1);
  vm.mem.setBytes(a, bytes.subarray(0, k));
  vm.mem.w8(a + k, 0);
  return bytes.length;
}
function* waitMs(vm, ms) { if (ms > 0) yield { t: 'delay', us: Math.round(ms * 1000) }; }

/* ---------------- function implementations ---------------- */
const IMPL = {
  pinMode: { fn: (vm, [p, m]) => hw(vm).pinMode(p, m) },
  digitalWrite: { fn: (vm, [p, v]) => hw(vm).digitalWrite(p, v) },
  digitalRead: { fn: (vm, [p]) => hw(vm).digitalRead(p) },
  analogRead: { fn: (vm, [p]) => hw(vm).analogRead(p) },
  analogReadMilliVolts: { fn: (vm, [p]) => hw(vm).analogReadMilliVolts(p) },
  analogSetAttenuation: { fn: (vm, [a]) => hw(vm).setAttenuation(null, a) },
  analogSetPinAttenuation: { fn: (vm, [p, a]) => hw(vm).setAttenuation(p, a) },
  analogReadResolution: { fn: (vm, [b]) => hw(vm).setResolution(b) },
  millis: { fn: vm => Math.floor(hw(vm).bootUs() / 1000) >>> 0 },
  micros: { fn: vm => Math.floor(hw(vm).bootUs()) >>> 0 },
  esp_timer_get_time: { fn: vm => BigInt(Math.floor(hw(vm).bootUs())) },
  delay: { gen: true, fn: function* (vm, [ms]) { yield { t: 'delay', us: Number(ms) * 1000 }; } },
  vTaskDelay: { gen: true, fn: function* (vm, [t]) { yield { t: 'delay', us: Number(t) * 1000 }; } },
  delayMicroseconds: { gen: true, fn: function* (vm, [us]) { yield { t: 'run', us: Number(us) }; } },
  yield: { gen: true, fn: function* () { yield { t: 'run', us: 1 }; } },
  random: { fn: (vm, args) => { const r = hw(vm).random(); if (args.length === 1) { const n = Number(args[0]); return n <= 0 ? 0 : Math.floor(r * n); } const lo = Number(args[0]), hi = Number(args[1]); return hi <= lo ? lo : lo + Math.floor(r * (hi - lo)); } },
  randomSeed: { fn: () => undefined },
  esp_random: { fn: vm => Math.floor(hw(vm).random() * 4294967296) >>> 0 },
  memcpy: { fn: (vm, [d, s, n]) => { vm.mem.copy(d, s, n); return d; } },
  memmove: { fn: (vm, [d, s, n]) => { vm.mem.copy(d, s, n); return d; } },
  memcmp: { fn: (vm, [a, b, n]) => { const x = vm.mem.bytes(a, n), y = vm.mem.bytes(b, n); for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; } },
  memset: { fn: (vm, [s, c, n]) => { vm.mem.fill(s, n, c & 255); return s; } },
  strlen: { fn: (vm, [s]) => new TextEncoder().encode(cstr(vm, s)).length },
  strcmp: { fn: (vm, [a, b]) => { const x = cstr(vm, a), y = cstr(vm, b); return x < y ? -1 : x > y ? 1 : 0; } },
  strncmp: { fn: (vm, [a, b, n]) => { const x = cstr(vm, a).slice(0, n), y = cstr(vm, b).slice(0, n); return x < y ? -1 : x > y ? 1 : 0; } },
  strcpy: { fn: (vm, [d, s]) => { const b = vm.mem.bytes(s, new TextEncoder().encode(cstr(vm, s)).length + 1); vm.mem.setBytes(d, b); return d; } },
  strncpy: { fn: (vm, [d, s, n]) => { const t = new TextEncoder().encode(cstr(vm, s)); const b = new Uint8Array(n); b.set(t.subarray(0, n)); vm.mem.setBytes(d, b); return d; } },
  strcat: { fn: (vm, [d, s]) => { const a = new TextEncoder().encode(cstr(vm, d)).length; const t = vm.mem.bytes(s, new TextEncoder().encode(cstr(vm, s)).length + 1); vm.mem.setBytes(d + a, t); return d; } },
  strstr: { fn: (vm, [h, n]) => { const H = cstr(vm, h), N = cstr(vm, n); const i = H.indexOf(N); return i < 0 ? 0 : h + new TextEncoder().encode(H.slice(0, i)).length; } },
  strchr: { fn: (vm, [s, c]) => { const S = cstr(vm, s); const i = S.indexOf(String.fromCharCode(c & 255)); return i < 0 ? 0 : s + i; } },
  atoi: { fn: (vm, [s]) => (parseInt(cstr(vm, s), 10) | 0) || 0 },
  atol: { fn: (vm, [s]) => (parseInt(cstr(vm, s), 10) | 0) || 0 },
  atof: { fn: (vm, [s]) => parseFloat(cstr(vm, s)) || 0 },
  snprintf: { fn: (vm, args, ctx) => { const [buf, n, fmt, ...rest] = args; const s = SP.formatC(vm, cstr(vm, fmt), fmtArgs(rest, ctx.tys.slice(3))); if (n > 0 && !buf) throw new Fault('StoreProhibited', 'snprintf into a null buffer'); return writeCstr(vm, buf, Number(n), s); } },
  sprintf: { fn: (vm, args, ctx) => { const [buf, fmt, ...rest] = args; const s = SP.formatC(vm, cstr(vm, fmt), fmtArgs(rest, ctx.tys.slice(2))); return writeCstr(vm, buf, 1 << 30, s); } },
  printf: { fn: (vm, args, ctx) => { const [fmt, ...rest] = args; const s = SP.formatC(vm, cstr(vm, fmt), fmtArgs(rest, ctx.tys.slice(1))); hw(vm).logPrintf(s); return s.length; } },
  sscanf: { fn: (vm, args, ctx) => {
    const [src, fmt, ...outs] = args;
    const vals = SP.scanC(cstr(vm, src), cstr(vm, fmt));
    vals.forEach((v, i) => {
      if (i >= outs.length) return;
      const t = ctx.tys[i + 2].canon;
      if (t.k !== 'ptr') throw new Fault('StoreProhibited', 'sscanf needs pointers (&variable) for its outputs');
      if (!outs[i]) throw new Fault('StoreProhibited', 'sscanf output pointer is null');
      if (v.conv === 's') writeCstr(vm, outs[i], 1 << 20, v.v);
      else { const et = t.to.canon; vm.mem.write(outs[i], et.k === 'enum' ? et.base.canon.size : et.size, v.v); }
    });
    return vals.length;
  } },
  malloc: { fn: (vm, [n]) => vm.malloc(Number(n), false) },
  calloc: { fn: (vm, [n, s]) => { const a = vm.malloc(Number(n) * Number(s), false); if (a) vm.mem.fill(a, Number(n) * Number(s), 0); return a; } },
  ps_malloc: { fn: (vm, [n]) => vm.malloc(Number(n), true) },
  free: { fn: (vm, [p]) => vm.free(p) },
  abort: { fn: () => { throw new Fault('abort()', 'abort() was called'); } },
  psramFound: { fn: vm => (vm.psram ? 1 : 0) },
  gettimeofday: { fn: (vm, [tv]) => { if (tv) { const us = hw(vm).wallUs(); vm.mem.write(tv, 8, BigInt(Math.floor(us / 1e6))); vm.mem.write(tv + 8, 4, Math.floor(us % 1e6)); } return 0; } },
  settimeofday: { fn: (vm, [tv]) => { if (tv) { const s = Number(vm.mem.read(tv, 8, true)), u = vm.mem.read(tv + 8, 4, true); hw(vm).setWallUs(s * 1e6 + u); } return 0; } },
  time: { fn: (vm, [p]) => { const s = BigInt(Math.floor(hw(vm).wallUs() / 1e6)); if (p) vm.mem.write(p, 8, s); return s; } },
  esp_sleep_get_wakeup_cause: { fn: vm => hw(vm).wakeCause() },
  esp_sleep_enable_ext0_wakeup: { fn: (vm, [p, l]) => hw(vm).enableExt0(p, l) },
  esp_sleep_enable_ext1_wakeup_io: { fn: (vm, [m, mode]) => hw(vm).enableExt1(m, mode) },
  esp_sleep_enable_ext1_wakeup: { fn: (vm, [m, mode]) => hw(vm).enableExt1(m, mode) },
  esp_sleep_enable_timer_wakeup: { fn: (vm, [us]) => hw(vm).enableTimerWake(us) },
  esp_sleep_disable_wakeup_source: { fn: (vm, [s]) => hw(vm).disableWake(s) },
  esp_sleep_get_ext1_wakeup_status: { fn: vm => hw(vm).ext1Status() },
  esp_deep_sleep_start: { gen: true, fn: function* (vm) { yield { t: 'deepsleep' }; } },
  esp_deep_sleep: { gen: true, fn: function* (vm, [us]) { hw(vm).enableTimerWake(us); yield { t: 'deepsleep' }; } },
  gpio_hold_en: { fn: (vm, [p]) => hw(vm).gpioHold(p, true) },
  gpio_hold_dis: { fn: (vm, [p]) => hw(vm).gpioHold(p, false) },
  gpio_deep_sleep_hold_en: { fn: vm => hw(vm).deepSleepHold(true) },
  gpio_deep_sleep_hold_dis: { fn: vm => hw(vm).deepSleepHold(false) },
  rtc_gpio_isolate: { fn: (vm, [p]) => hw(vm).rtcIsolate(p) },
  rtc_gpio_init: { fn: (vm, [p]) => hw(vm).rtcCheck(p) },
  rtc_gpio_deinit: { fn: (vm, [p]) => hw(vm).rtcCheck(p) },
  rtc_gpio_pullup_en: { fn: (vm, [p]) => hw(vm).rtcPull(p, 'up', true) },
  rtc_gpio_pullup_dis: { fn: (vm, [p]) => hw(vm).rtcPull(p, 'up', false) },
  rtc_gpio_pulldown_en: { fn: (vm, [p]) => hw(vm).rtcPull(p, 'down', true) },
  rtc_gpio_pulldown_dis: { fn: (vm, [p]) => hw(vm).rtcPull(p, 'down', false) },
  rtc_gpio_hold_en: { fn: (vm, [p]) => hw(vm).gpioHold(p, true) },
  rtc_gpio_hold_dis: { fn: (vm, [p]) => hw(vm).gpioHold(p, false) },
  rtc_gpio_is_valid_gpio: { fn: (vm, [p]) => (hw(vm).isRtcPin(p) ? 1 : 0) },
  xQueueCreate: { fn: (vm, [len, size]) => hw(vm).queueCreate(len, size) },
  xQueueSend: { gen: true, fn: function* (vm, [q, item, ticks]) { return yield* hw(vm).queueSend(q, item, ticks); } },
  xQueueReceive: { gen: true, fn: function* (vm, [q, buf, ticks]) { return yield* hw(vm).queueReceive(q, buf, ticks); } },
  uxQueueMessagesWaiting: { fn: (vm, [q]) => hw(vm).queueCount(q) },
  pdMS_TO_TICKS: { fn: (vm, [ms]) => ms >>> 0 },
  esp_wifi_get_mac: { fn: (vm, [ifx, mac]) => { vm.mem.setBytes(mac, Uint8Array.from(hw(vm).mac)); return 0; } },
  esp_wifi_set_channel: { fn: (vm, [ch]) => hw(vm).wifiSetChannel(ch) },
  esp_now_init: { fn: vm => hw(vm).nowInit() },
  esp_now_deinit: { fn: vm => hw(vm).nowDeinit() },
  esp_now_register_recv_cb: { fn: (vm, [f]) => hw(vm).nowRegister('recv', f), cbHint: 'on core 3.3.8 the receive callback is void onDataRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len)' },
  esp_now_register_send_cb: { fn: (vm, [f]) => hw(vm).nowRegister('send', f), cbHint: 'on core 3.3.8 the send callback is void onDataSent(const wifi_tx_info_t *info, esp_now_send_status_t status)' },
  esp_now_unregister_recv_cb: { fn: vm => hw(vm).nowRegister('recv', 0) },
  esp_now_unregister_send_cb: { fn: vm => hw(vm).nowRegister('send', 0) },
  esp_now_add_peer: { fn: (vm, [p]) => hw(vm).nowAddPeer(p) },
  esp_now_del_peer: { fn: (vm, [m]) => hw(vm).nowDelPeer(m) },
  esp_now_is_peer_exist: { fn: (vm, [m]) => (hw(vm).nowIsPeer(m) ? 1 : 0) },
  esp_now_send: { gen: true, fn: function* (vm, [m, d, n]) { return yield* hw(vm).nowSend(m, d, n); } },
  esp_camera_init: { gen: true, fn: function* (vm, [cfg]) { return yield* hw(vm).cameraInit(cfg); } },
  esp_camera_deinit: { fn: vm => hw(vm).cameraDeinit() },
  esp_camera_fb_get: { gen: true, fn: function* (vm) { return yield* hw(vm).cameraGet(); } },
  esp_camera_fb_return: { fn: (vm, [fb]) => hw(vm).cameraReturn(fb) },
};

const GENERIC = {
  min: { generic: 2, fn: (vm, [a, b]) => (a < b ? a : b) },
  max: { generic: 2, fn: (vm, [a, b]) => (a > b ? a : b) },
  abs: { generic: 1, fn: (vm, [a]) => (a < 0 ? -a : a) },
};

/* ---------------- classes ---------------- */
function strLv(obj) { return obj.addr; }
const StringSpec = {
  defaultValue: () => '',
  copy: (vm, v) => v,
  convertFrom(from) {
    const c = from.canon;
    if (c.k === 'class') return c.name === 'String';
    if (c.k === 'ptr' || c.k === 'arr') { const e = (c.to || c.of).canon; return e.k === 'int' && e.size === 1; }
    if (c.k === 'int' || c.k === 'enum' || c.k === 'float') return true;
    return false;
  },
  convertValue: (vm, v, from) => argText(vm, v, from),
  text: (vm, v, t) => argText(vm, v, t),
  appendText: (vm, v, t) => argText(vm, v, t),
  charAt: (vm, s, k) => (k >= 0 && k < s.length ? s.charCodeAt(k) & 255 : 0),
  construct: (vm, vals, tys) => (vals.length ? (tys[1] && tys[0].canon.k !== 'float' ? printText(vm, vals[0], tys[0], vals[1]) : argText(vm, vals[0], tys[0])) : ''),
  checkCtor(tys, err) { if (tys.length > 2) err('no matching function for call to String(...)'); },
};
const sv = (vm, o) => (o.addr != null ? vm.objGet(o.addr, StringSpec.type) : o.value);
const sset = (vm, o, s) => { if (o.addr != null) vm.objSet(o.addr, StringSpec.type, s); };
StringSpec.methods = {
  length: { ret: T.uint, arity: 0, impl: (vm, o) => new TextEncoder().encode(sv(vm, o)).length },
  isEmpty: { ret: T.bool, arity: 0, impl: (vm, o) => (sv(vm, o).length ? 0 : 1) },
  c_str: { ret: SP.ptrT(SP.qual(T.char, true)), arity: 0, impl: (vm, o) => vm.cstrFor(o.addr != null ? o.addr : 'tmp' + (vm.tmpKey = (vm.tmpKey || 0) + 1) % 64, sv(vm, o)) },
  indexOf: { ret: T.int, arity: [1, 2], impl: (vm, o, [x, from], ctx) => sv(vm, o).indexOf(argText(vm, x, ctx.tys[0]), from === undefined ? 0 : from) },
  lastIndexOf: { ret: T.int, arity: [1, 2], impl: (vm, o, [x], ctx) => sv(vm, o).lastIndexOf(argText(vm, x, ctx.tys[0])) },
  substring: { ret: () => StringSpec.type, arity: [1, 2], impl: (vm, o, [a, b]) => { const s = sv(vm, o); return b === undefined ? s.substring(a) : s.substring(a, b); } },
  charAt: { ret: T.char, arity: 1, impl: (vm, o, [k]) => StringSpec.charAt(vm, sv(vm, o), k) },
  toInt: { ret: T.long, arity: 0, impl: (vm, o) => (parseInt(sv(vm, o), 10) | 0) || 0 },
  toFloat: { ret: T.float, arity: 0, impl: (vm, o) => Math.fround(parseFloat(sv(vm, o)) || 0) },
  startsWith: { ret: T.bool, arity: 1, impl: (vm, o, [x], ctx) => (sv(vm, o).startsWith(argText(vm, x, ctx.tys[0])) ? 1 : 0) },
  endsWith: { ret: T.bool, arity: 1, impl: (vm, o, [x], ctx) => (sv(vm, o).endsWith(argText(vm, x, ctx.tys[0])) ? 1 : 0) },
  equals: { ret: T.bool, arity: 1, impl: (vm, o, [x], ctx) => (sv(vm, o) === argText(vm, x, ctx.tys[0]) ? 1 : 0) },
  remove: { ret: T.void, arity: [1, 2], impl: (vm, o, [i, n]) => { const s = sv(vm, o); sset(vm, o, n === undefined ? s.slice(0, i) : s.slice(0, i) + s.slice(i + n)); } },
  trim: { ret: T.void, arity: 0, impl: (vm, o) => sset(vm, o, sv(vm, o).trim()) },
  toUpperCase: { ret: T.void, arity: 0, impl: (vm, o) => sset(vm, o, sv(vm, o).toUpperCase()) },
  toLowerCase: { ret: T.void, arity: 0, impl: (vm, o) => sset(vm, o, sv(vm, o).toLowerCase()) },
  replace: { ret: T.void, arity: 2, impl: (vm, o, [a, b], ctx) => sset(vm, o, sv(vm, o).split(argText(vm, a, ctx.tys[0])).join(argText(vm, b, ctx.tys[1]))) },
  concat: { ret: T.bool, arity: 1, impl: (vm, o, [x], ctx) => { sset(vm, o, sv(vm, o) + argText(vm, x, ctx.tys[0])); return 1; } },
  reserve: { ret: T.bool, arity: 1, impl: () => 1 },
};
void strLv;

function serialMethods(kind) {
  const out = (vm, o, text) => hw(vm).serialOut(o, text);
  return {
    begin: { ret: T.void, arity: [0, 4], impl: (vm, o, args) => hw(vm).serialBegin(o, args) },
    end: { ret: T.void, arity: 0, impl: (vm, o) => hw(vm).serialEnd(o) },
    print: { ret: T.uint, arity: [1, 2], typeCheck: (tys, a, err) => { if (tys[0].canon.k === 'struct') err(`no matching function for call to 'print(${SP.typeStr(tys[0])})'`); }, impl: (vm, o, [v, x], ctx) => { const s = printText(vm, v, ctx.tys[0], x); out(vm, o, s); return s.length; } },
    println: { ret: T.uint, arity: [0, 2], typeCheck: (tys, a, err) => { if (tys[0] && tys[0].canon.k === 'struct') err(`no matching function for call to 'println(${SP.typeStr(tys[0])})'`); }, impl: (vm, o, [v, x], ctx) => { const s = (ctx.tys.length ? printText(vm, v, ctx.tys[0], x) : '') + '\r\n'; out(vm, o, s); return s.length; } },
    printf: { ret: T.uint, noClassArgs: true, check: (n, err) => { if (n < 1) err('printf needs a format string'); }, typeCheck: (tys, a, err) => { const c = tys[0].canon; if (!(c.k === 'ptr' || c.k === 'arr')) err(`invalid conversion: the first argument of printf must be a format string`); }, impl: (vm, o, args, ctx) => { const s = SP.formatC(vm, cstr(vm, args[0]), fmtArgs(args.slice(1), ctx.tys.slice(1))); out(vm, o, s); return s.length; } },
    write: { ret: T.uint, arity: [1, 2], impl: (vm, o, [a, n], ctx) => { if (n === undefined) { out(vm, o, String.fromCharCode(Number(a) & 255), true); return 1; } const b = vm.mem.bytes(a, Number(n)); hw(vm).serialWriteBytes(o, b); return Number(n); } },
    available: { ret: T.int, arity: 0, impl: (vm, o) => hw(vm).serialAvailable(o) },
    read: { ret: T.int, arity: 0, impl: (vm, o) => hw(vm).serialRead(o) },
    peek: { ret: T.int, arity: 0, impl: (vm, o) => hw(vm).serialPeek(o) },
    flush: { ret: T.void, arity: 0, gen: true, impl: function* (vm, o) { yield* hw(vm).serialFlush(o); } },
    updateBaudRate: { ret: T.void, arity: 1, impl: (vm, o, [b]) => hw(vm).serialBaud(o, b) },
    setRxBufferSize: { ret: T.uint, arity: 1, impl: (vm, o, [n]) => n },
    setTimeout: { ret: T.void, arity: 1, impl: () => undefined },
    readStringUntil: { ret: () => StringSpec.type, arity: 1, gen: true, impl: function* (vm, o, [c]) { return yield* hw(vm).serialReadUntil(o, Number(c) & 255); } },
  };
}
const SerialSpec = {
  header: 'core',
  defaultValue: vm => ({ kind: 'uart', num: -1 }),
  toBool: (vm, v) => hw(vm).serialReady(v),
  construct: (vm, vals) => ({ kind: 'uart', num: Number(vals[0] || 0), user: true }),
  checkCtor(tys, err) { if (tys.length !== 1) err(`no matching function for call to 'HardwareSerial()' (give the UART number, e.g. HardwareSerial SerialAT(1);)`); },
  copy: (vm, v) => v,
  methods: serialMethods('uart'),
};
const HwcdcSpec = Object.assign({}, SerialSpec, { construct: undefined, defaultValue: () => ({ kind: 'usb', num: 0 }) });

const WifiSpec = {
  header: 'wifi',
  defaultValue: () => ({ kind: 'wifi' }),
  methods: {
    mode: { ret: T.bool, arity: 1, gen: true, impl: function* (vm, o, [m]) { return yield* hw(vm).wifiMode(m); } },
    setChannel: { ret: T.bool, arity: [1, 2], impl: (vm, o, [ch]) => (hw(vm).wifiSetChannel(ch) === 0 ? 1 : 0) },
    channel: { ret: T.uchar, arity: 0, impl: vm => hw(vm).wifiChannel() },
    macAddress: { ret: () => StringSpec.type, arity: 0, impl: vm => hw(vm).wifiMacString() },
    setTxPower: { ret: T.bool, arity: 1, impl: (vm, o, [p]) => hw(vm).wifiTxPower(p) },
    disconnect: { ret: T.bool, arity: [0, 2], impl: () => 1 },
  },
};
const FsSpec = {
  header: 'fs',
  defaultValue: () => ({ kind: 'fs' }),
  methods: {
    begin: { ret: T.bool, arity: [0, 4], gen: true, impl: function* (vm, o, [fmt]) { return yield* hw(vm).fsBegin(!!fmt); } },
    end: { ret: T.void, arity: 0, impl: vm => hw(vm).fsEnd() },
    format: { ret: T.bool, arity: 0, gen: true, impl: function* (vm) { return yield* hw(vm).fsFormat(); } },
    open: { ret: () => FileSpec.type, arity: [1, 3], impl: (vm, o, [p, m]) => hw(vm).fsOpen(cstr(vm, p), m ? cstr(vm, m) : 'r') },
    exists: { ret: T.bool, arity: 1, impl: (vm, o, [p]) => (hw(vm).fsExists(cstr(vm, p)) ? 1 : 0) },
    remove: { ret: T.bool, arity: 1, gen: true, typeCheck: (tys, a, err) => { if (tys[0].canon.k === 'class') err(`no matching function for call to 'remove(String&)' (pass .c_str())`); }, impl: function* (vm, o, [p]) { return yield* hw(vm).fsRemove(cstr(vm, p)); } },
    mkdir: { ret: T.bool, arity: 1, impl: (vm, o, [p]) => (hw(vm).fsMkdir(cstr(vm, p)) ? 1 : 0) },
    rmdir: { ret: T.bool, arity: 1, impl: (vm, o, [p]) => (hw(vm).fsRmdir(cstr(vm, p)) ? 1 : 0) },
    totalBytes: { ret: T.uint, arity: 0, impl: vm => hw(vm).fsTotal() },
    usedBytes: { ret: T.uint, arity: 0, impl: vm => hw(vm).fsUsed() },
  },
};
/* LittleFS.remove(String) works in the real library (it takes const String&): accept both. */
FsSpec.methods.remove.typeCheck = null;
FsSpec.methods.remove.impl = function* (vm, o, [p], ctx) { return yield* hw(vm).fsRemove(argText(vm, p, ctx.tys[0])); };
FsSpec.methods.open.impl = (vm, o, [p, m], ctx) => hw(vm).fsOpen(argText(vm, p, ctx.tys[0]), m ? argText(vm, m, ctx.tys[1]) : 'r');
FsSpec.methods.exists.impl = (vm, o, [p], ctx) => (hw(vm).fsExists(argText(vm, p, ctx.tys[0])) ? 1 : 0);
FsSpec.methods.mkdir.impl = (vm, o, [p], ctx) => (hw(vm).fsMkdir(argText(vm, p, ctx.tys[0])) ? 1 : 0);

const FileSpec = {
  header: 'fs',
  defaultValue: () => ({ kind: 'file', h: null }),
  copy: (vm, v) => v,
  toBool: (vm, v) => !!(v && v.h && !v.h.closed),
  destroy: (vm, v) => { if (v && v.h && !v.h.closed && v.h.refs !== undefined) { v.h.refs--; if (v.h.refs <= 0) hw(vm).fileClose(v.h); } },
  methods: {
    name: { ret: SP.ptrT(SP.qual(T.char, true)), arity: 0, impl: (vm, o) => { const f = fv(vm, o); return vm.cstrFor('fname:' + (f.h ? f.h.id : 0), f.h ? f.h.name : ''); } },
    path: { ret: SP.ptrT(SP.qual(T.char, true)), arity: 0, impl: (vm, o) => { const f = fv(vm, o); return vm.cstrFor('fpath:' + (f.h ? f.h.id : 0), f.h ? f.h.path : ''); } },
    size: { ret: T.uint, arity: 0, impl: (vm, o) => hw(vm).fileSize(need(vm, o)) },
    isDirectory: { ret: T.bool, arity: 0, impl: (vm, o) => (need(vm, o).dir ? 1 : 0) },
    available: { ret: T.int, arity: 0, impl: (vm, o) => hw(vm).fileAvailable(need(vm, o)) },
    read: { ret: (tys) => (tys.length ? T.uint : T.int), arity: [0, 2], impl: (vm, o, [buf, n]) => (buf === undefined ? hw(vm).fileReadByte(need(vm, o)) : hw(vm).fileRead(need(vm, o), buf, Number(n))) },
    write: { ret: T.uint, arity: [1, 2], gen: true, impl: function* (vm, o, [a, n]) { return yield* hw(vm).fileWrite(need(vm, o), n === undefined ? Uint8Array.of(Number(a) & 255) : vm.mem.bytes(a, Number(n))); } },
    print: { ret: T.uint, arity: [1, 2], gen: true, impl: function* (vm, o, [v, x], ctx) { const s = printText(vm, v, ctx.tys[0], x); return yield* hw(vm).fileWrite(need(vm, o), new TextEncoder().encode(s)); } },
    println: { ret: T.uint, arity: [0, 2], gen: true, impl: function* (vm, o, [v, x], ctx) { const s = (ctx.tys.length ? printText(vm, v, ctx.tys[0], x) : '') + '\r\n'; return yield* hw(vm).fileWrite(need(vm, o), new TextEncoder().encode(s)); } },
    seek: { ret: T.bool, arity: [1, 2], impl: (vm, o, [p]) => hw(vm).fileSeek(need(vm, o), p) },
    position: { ret: T.uint, arity: 0, impl: (vm, o) => need(vm, o).pos || 0 },
    flush: { ret: T.void, arity: 0, impl: () => undefined },
    close: { ret: T.void, arity: 0, impl: (vm, o) => { const f = fv(vm, o); if (f.h) hw(vm).fileClose(f.h); } },
    openNextFile: { ret: () => FileSpec.type, arity: [0, 1], impl: (vm, o) => hw(vm).fileNext(need(vm, o)) },
    rewindDirectory: { ret: T.void, arity: 0, impl: (vm, o) => { need(vm, o).dirPos = 0; } },
  },
};
function fv(vm, o) { return o.addr != null ? vm.objGet(o.addr, FileSpec.type) : o.value; }
function need(vm, o) { const f = fv(vm, o); if (!f || !f.h || f.h.closed) throw new Fault('LoadProhibited', 'using a File that is not open (check "if (!f)" after open)'); return f.h; }

const PrefsSpec = {
  header: 'prefs',
  defaultValue: () => ({ kind: 'prefs', ns: null, ro: false }),
  copy: (vm, v) => v,
  methods: {
    begin: { ret: T.bool, arity: [1, 3], impl: (vm, o, [n, ro]) => hw(vm).prefsBegin(pv(vm, o), cstr(vm, n), !!ro) },
    end: { ret: T.void, arity: 0, impl: (vm, o) => { pv(vm, o).ns = null; } },
    clear: { ret: T.bool, arity: 0, gen: true, impl: function* (vm, o) { return yield* hw(vm).prefsClear(pv(vm, o)); } },
    remove: { ret: T.bool, arity: 1, gen: true, impl: function* (vm, o, [k]) { return yield* hw(vm).prefsRemove(pv(vm, o), cstr(vm, k)); } },
    isKey: { ret: T.bool, arity: 1, impl: (vm, o, [k]) => (hw(vm).prefsHas(pv(vm, o), cstr(vm, k)) ? 1 : 0) },
    freeEntries: { ret: T.uint, arity: 0, impl: () => 400 },
    getString: { ret: () => StringSpec.type, arity: [1, 2], impl: (vm, o, [k, d], ctx) => { const v = hw(vm).prefsGet(pv(vm, o), cstr(vm, k), 'str'); return v === undefined ? (d === undefined ? '' : argText(vm, d, ctx.tys[1])) : v; } },
    putString: { ret: T.uint, arity: 2, gen: true, impl: function* (vm, o, [k, v], ctx) { const s = argText(vm, v, ctx.tys[1]); return yield* hw(vm).prefsPut(pv(vm, o), cstr(vm, k), 'str', s, s.length); } },
  },
};
function pv(vm, o) { return o.addr != null ? vm.objGet(o.addr, PrefsSpec.type) : o.value; }
for (const [suffix, kind, ty, size] of [['UChar', 'u8', T.uchar, 1], ['Char', 'i8', T.schar, 1], ['UShort', 'u16', T.ushort, 2], ['Short', 'i16', T.short, 2], ['UInt', 'u32', T.uint, 4], ['Int', 'i32', T.int, 4], ['ULong', 'u32', T.ulong, 4], ['Long', 'i32', T.long, 4], ['Bool', 'u8', T.bool, 1], ['Float', 'f32', T.float, 4], ['ULong64', 'u64', T.ullong, 8], ['Long64', 'i64', T.llong, 8]]) {
  const W = SP.wrapper ? null : null; void W;
  PrefsSpec.methods['get' + suffix] = { ret: ty, arity: [1, 2], impl: (vm, o, [k, d]) => { const v = hw(vm).prefsGet(pv(vm, o), cstr(vm, k), kind); return v === undefined ? (d === undefined ? (size === 8 ? 0n : 0) : d) : v; } };
  PrefsSpec.methods['put' + suffix] = { ret: T.uint, arity: 2, gen: true, impl: function* (vm, o, [k, v]) { return yield* hw(vm).prefsPut(pv(vm, o), cstr(vm, k), kind, v, size); } };
}

const EspSpec = {
  header: 'core',
  defaultValue: () => ({ kind: 'esp' }),
  methods: {
    restart: { ret: T.void, arity: 0, gen: true, impl: function* () { yield { t: 'restart' }; } },
    getFreeHeap: { ret: T.uint, arity: 0, impl: vm => vm.heap.freeBytes() },
    getFreePsram: { ret: T.uint, arity: 0, impl: vm => (vm.psram ? vm.psram.freeBytes() : 0) },
    getPsramSize: { ret: T.uint, arity: 0, impl: vm => (vm.psram ? vm.psram.size : 0) },
    getChipModel: { ret: SP.ptrT(SP.qual(T.char, true)), arity: 0, impl: vm => vm.cstrFor('chip', hw(vm).chipModel) },
    getEfuseMac: { ret: T.ullong, arity: 0, impl: vm => { let n = 0n; hw(vm).mac.slice().reverse().forEach(b => { n = (n << 8n) | BigInt(b); }); return n; } },
  },
};

const HINTS = {
  LED_BUILTIN: 'this simulator does not define LED_BUILTIN for your boards: your own test found it did not map correctly — use the GPIO number (XIAO user LED: 21, LILYGO LED: 12)',
  SerialAT: "declare it first: HardwareSerial SerialAT(1);",
  WiFi: "did you forget '#include <WiFi.h>'?",
  LittleFS: "did you forget '#include <LittleFS.h>'?",
};

SP.HAL = {
  groups: GROUPS,
  headerFiles: HEADER_FILES,
  impl: IMPL,
  generic: GENERIC,
  consts: CONSTS,
  defines: DEFINES,
  hints: HINTS,
  noReturn: ['esp_deep_sleep_start', 'esp_deep_sleep', 'abort'],
  classes: { String: StringSpec, HardwareSerial: SerialSpec, HWCDC: HwcdcSpec, WiFiClass: WifiSpec, LittleFSFS: FsSpec, File: FileSpec, Preferences: PrefsSpec, EspClass: EspSpec },
  objects: { Serial: { cls: 'HardwareSerial' }, WiFi: { cls: 'WiFiClass', header: 'wifi' }, LittleFS: { cls: 'LittleFSFS', header: 'fs' }, ESP: { cls: 'EspClass' } },
  unavailable: {},
  argText, printText,
};
StringSpec.header = 'core';
})(typeof globalThis !== 'undefined' ? globalThis : this);
