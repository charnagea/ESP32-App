/* Night Shift — every number the simulation uses, with its label and source.
   [M] measured on your hardware · [DS] datasheet/vendor (source key) · [E] estimate / sim choice.
   The game shows this table on its Assumptions page. Replace [E] values with your measurements. */
(function (G) {
'use strict';
const SP = G.SP = G.SP || {};
const LIST = [
  // boards: timing
  ['bootColdMs', 350, 'ms', 'E', 'Power-on to setup(), both boards', 'sim choice; not measured'],
  ['bootWakeMs', 180, 'ms', 'E', 'Deep-sleep wake to setup()', 'sim choice; not measured'],
  ['panicRebootMs', 300, 'ms', 'E', 'Crash message to reboot', 'sim choice'],
  ['wifiStartMs', 60, 'ms', 'E', 'WiFi.mode(WIFI_STA) start-up time', 'sim choice'],
  ['macReadyMs', 200, 'ms', 'E', 'WiFi.macAddress() reads 00:00… for this long after WiFi.mode() returns', 'chosen to match your observation M-10'],
  ['stmtUs', 2, 'µs', 'E', 'Simulated time per C++ statement', 'sim only: makes busy loops take time'],
  ['adcNoiseMv', 8, 'mV', 'E', 'ADC noise on a reading', 'sim choice'],
  ['xiaoMinV', 3.2, 'V', 'E', 'Lowest BAT+ voltage the XIAO runs from', 'regulator dropout unknown (REFERENCE §3); K-21 measures it'],
  // currents
  ['xiao.sleepMa', 3, 'mA', 'DS', 'XIAO ESP32-S3 Sense in deep sleep (board level)', 'SE (Seeed wiki), at 3.8 V'],
  ['xiao.idleMa', 43.2, 'mA', 'DS', 'XIAO Sense running, radios idle', 'SE'],
  ['xiao.wifiMa', 110, 'mA', 'DS', 'XIAO Sense with Wi-Fi active', 'SE (about 110 mA)'],
  ['xiao.cameraMa', 155, 'mA', 'DS', 'XIAO Sense camera running (average)', 'SE camera web app, about 155 mA'],
  ['xiao.cameraPeakMa', 366, 'mA', 'DS', 'XIAO Sense peak at image capture', 'SE, about 366 mA'],
  ['hub.sleepMa', 0.4, 'mA', 'E', 'LILYGO in deep sleep, modem off', 'PROJECT-STATE §6: 0.3–0.5 mA [E]; K-13 measures it'],
  ['hub.idleMa', 45, 'mA', 'E', 'LILYGO ESP32 awake, radio off', 'sim choice'],
  ['hub.wifiMa', 100, 'mA', 'DS', 'LILYGO ESP32 listening for ESP-NOW', 'REFERENCE §7 — unverified'],
  ['modem.offUa', 20, 'µA', 'DS', 'SIM7600 power-off leakage (max)', 'HD'],
  ['modem.idleMa', 18, 'mA', 'DS', 'SIM7600 LTE idle', 'HD'],
  ['modem.dataMa', 400, 'mA', 'E', 'SIM7600 average during an upload', 'PROJECT-STATE §6: 300–500 mA [E]'],
  ['modem.peakMa', 2000, 'mA', 'DS', 'SIM7600 transmit burst', 'HD'],
  ['pir.idleMa', 0.05, 'mA', 'DS', 'HC-SR501 quiescent', 'HC: under 50 µA'],
  // modem timing
  ['modem.pwrOnMinMs', 100, 'ms', 'DS', 'PWRKEY low to start the modem (minimum; 500 ms typical)', 'HD'],
  ['modem.pwrOffMinMs', 2500, 'ms', 'DS', 'PWRKEY low to stop the modem (minimum)', 'HD'],
  ['modem.uartReadyMs', 13500, 'ms', 'DS', 'Modem UART ready after power-on (13–14 s)', 'HD'],
  ['modem.registerMs', 8000, 'ms', 'E', 'Network registration with a good signal', 'sim choice; "full bars" at the site (you, 4 Nov)'],
  ['modem.cpofMs', 2000, 'ms', 'E', 'AT+CPOF until the modem is off', 'sim choice'],
  ['modem.httpMs', 2500, 'ms', 'E', 'Server answer after AT+HTTPACTION', 'sim choice'],
  ['modem.httpMaxBytes', 153600, 'B', 'DS', 'Largest AT+HTTPDATA body', 'AT §13.2.7'],
  ['modem.baud', 115200, 'baud', 'DS', 'Modem default UART speed', 'L2'],
  // PIR
  ['pir.warmupS', 60, 's', 'DS', 'HC-SR501 settling time after power-on', 'HC: about 1 minute, 0–3 outputs during it'],
  ['pir.minDelayS', 5, 's', 'DS', 'Shortest output pulse (delay pot fully anticlockwise)', 'HC (Electrokit sheet: 5–300 s); K-05 measures yours'],
  ['pir.blockS', 2.5, 's', 'DS', 'Blocked time after a pulse', 'REFERENCE §4'],
  ['pir.minRangeM', 3, 'm', 'DS', 'Detection range at minimum sensitivity', 'HC: about 3–7 m'],
  ['pir.maxRangeM', 7, 'm', 'DS', 'Detection range at maximum sensitivity', 'HC'],
  ['pir.angleDeg', 110, '°', 'DS', 'Detection cone', 'REFERENCE §4: 100–120°'],
  // radio
  ['espnowQueue', 4, 'frames', 'E', 'Frames in flight before esp_now_send() returns ESP_ERR_ESPNOW_NO_MEM', 'sim choice'],
  ['espnowUsPerByte', 8, 'µs', 'DS', 'Air time per byte at the default 1 Mbps', 'REFERENCE §7'],
  ['espnowOverheadUs', 400, 'µs', 'E', 'Per-frame overhead (preamble, ack, gaps)', 'sim choice'],
  ['espnowLoss', 0.02, '', 'E', 'Chance a frame is lost inside the post (~1.5 m)', 'unmeasured — K-10'],
  // storage
  ['nvsWriteUs', 6000, 'µs', 'E', 'One Preferences write', 'sim choice'],
  ['fsBytes', 1441792, 'B', 'DS', 'LittleFS partition, "Default 4MB with spiffs"', 'PART: spiffs 0x160000'],
  ['fsMountUs', 30000, 'µs', 'E', 'LittleFS.begin()', 'sim choice'],
  ['fsFormatUs', 600000, 'µs', 'E', 'LittleFS format on first begin(true)', 'sim choice'],
  ['fsRemoveUs', 8000, 'µs', 'E', 'Delete one file', 'sim choice'],
  ['fsWriteBytesPerUs', 0.15, 'B/µs', 'E', 'LittleFS write speed (150 KB/s)', 'sim choice'],
  // camera
  ['cameraInitMs', 400, 'ms', 'E', 'esp_camera_init()', 'sim choice'],
  ['cameraFrameMs', 120, 'ms', 'E', 'One JPEG frame', 'sim choice'],
  ['cameraTimeoutMs', 4000, 'ms', 'E', 'fb_get() waiting when no buffer is free', 'sim choice'],
  ['jpeg.SVGA', 25000, 'B', 'E', 'SVGA JPEG size at quality 12', 'PROJECT-STATE §5 data path: about 25 KB'],
  // battery and wiring
  ['battery.mAh', 3000, 'mAh', 'DS', '18650 label capacity', 'the cell\'s label as given in the files (Q5 unanswered)'],
  ['battery.rIntOhm', 0.12, 'Ω', 'E', 'Cell internal resistance', 'sim choice; next-steps item 8 measures sag'],
  ['battery.tripA', 3, 'A', 'DS', 'DW01 over-current trip', 'L2'],
  ['battery.cutoffV', 2.5, 'V', 'DS', 'DW01 under-voltage cutoff', 'L2'],
  ['hubAdcRatio', 2.06, '×', 'E', 'True ratio of the LILYGO battery divider in this sim (your board\'s is unknown)', 'hidden on purpose: calibrate it (I-07)'],
  ['riser20AwgV', 0.04, 'V', 'E', 'Drop on 1.5 m of 20 AWG riser at 0.366 A, there and back', 'PROJECT-STATE L-1'],
  ['riser22AwgV', 0.06, 'V', 'E', 'Drop on 1.5 m of 22 AWG riser at 0.366 A, there and back', 'PROJECT-STATE L-1'],
];
const A = { xiao: {}, hub: {}, modem: {}, pir: {}, battery: {}, jpeg: {} };
for (const [k, v] of LIST) { const p = k.split('.'); if (p.length === 2) A[p[0]][p[1]] = v; else A[k] = v; }
A.xiaoCamPins = { pin_xclk: 10, pin_sccb_sda: 40, pin_sccb_scl: 39, pin_d7: 48, pin_d6: 11, pin_d5: 12, pin_d4: 14, pin_d3: 16, pin_d2: 18, pin_d1: 17, pin_d0: 15, pin_vsync: 38, pin_href: 47, pin_pclk: 13, pin_pwdn: -1, pin_reset: -1 };
A.LIST = LIST;
SP.ASSUME = A;
})(typeof globalThis !== 'undefined' ? globalThis : this);
