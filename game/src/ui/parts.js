/* Night Shift — how each part looks on the workbench, and where its pins are.
   Pin order on the drawings follows the common published layout, NOT a check of your boards:
   the XIAO edge order and the HC-SR501 pin order are [unverified] here — read the silkscreen. */
(function (G) {
'use strict';
const SP = G.SP;
const UI = SP.UI = SP.UI || {};

const P = {};
/* XIAO ESP32-S3 Sense, USB at the top. Battery pads are on the underside. */
P.xiao = { w: 150, h: 220, pins: (() => {
  const o = {}; const left = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6'], right = ['5V', 'GND', '3V3', 'D10', 'D9', 'D8', 'D7'];
  left.forEach((n, i) => { o[n] = { x: 0, y: 46 + i * 20, side: 'l' }; });
  right.forEach((n, i) => { o[n] = { x: 150, y: 46 + i * 20, side: 'r' }; });
  o['BAT-'] = { x: 55, y: 220, side: 'b', back: true }; o['BAT+'] = { x: 95, y: 220, side: 'b', back: true };
  return o; })() };
P.lilygo = { w: 200, h: 290, pins: (() => {
  const o = {}; const col = ['VBAT', 'GND', '3V3', '5V', 'IO39', 'IO13', 'IO14'], col2 = ['IO21', 'IO22', 'IO18', 'IO19', 'IO23', 'IO5', 'IO0'];
  col.forEach((n, i) => { o[n] = { x: 200, y: 60 + i * 26, side: 'r' }; });
  col2.forEach((n, i) => { o[n] = { x: 140 + 0, y: 290, side: 'b', skip: true }; });
  return o; })() };
/* only the first column is drawn as a header; the rest exist for completeness */
P.hcsr501 = { w: 130, h: 118, pins: { VCC: { x: 35, y: 118, side: 'b' }, OUT: { x: 65, y: 118, side: 'b' }, GND: { x: 95, y: 118, side: 'b' }, H: { x: 130, y: 40, side: 'r' } } };
P.tps22918 = { w: 120, h: 92, pins: { VIN: { x: 0, y: 22, side: 'l' }, ON: { x: 0, y: 46, side: 'l' }, GND: { x: 0, y: 70, side: 'l' }, VOUT: { x: 120, y: 22, side: 'r' }, QOD: { x: 120, y: 46, side: 'r' }, CT: { x: 120, y: 70, side: 'r' } } };
P.bat54c = { w: 90, h: 64, pins: { A1: { x: 0, y: 18, side: 'l' }, A2: { x: 0, y: 46, side: 'l' }, K: { x: 90, y: 32, side: 'r' } } };
P.diode = { w: 92, h: 30, pins: { A: { x: 0, y: 15, side: 'l' }, K: { x: 92, y: 15, side: 'r' } } };
P.resistor = { w: 100, h: 28, pins: { '1': { x: 0, y: 14, side: 'l' }, '2': { x: 100, y: 14, side: 'r' } } };
P.cap = { w: 74, h: 54, pins: { '+': { x: 0, y: 27, side: 'l' }, '-': { x: 74, y: 27, side: 'r' } } };
P.fuse = { w: 96, h: 28, pins: { '1': { x: 0, y: 14, side: 'l' }, '2': { x: 96, y: 14, side: 'r' } } };
P.sw = { w: 70, h: 30, pins: { '1': { x: 0, y: 15, side: 'l' }, '2': { x: 70, y: 15, side: 'r' } } };
UI.PARTGEOM = P;

UI.pinXY = (part, pin) => {
  const g = P[part.type]; const p = g.pins[pin];
  return { x: part.x + p.x, y: part.y + p.y, side: p.side };
};

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
UI.esc = esc;

function pinDots(part) {
  const g = P[part.type]; let s = '';
  for (const [name, p] of Object.entries(g.pins)) {
    if (p.skip) continue;
    const x = p.x, y = p.y;
    const lx = p.side === 'l' ? x + 8 : p.side === 'r' ? x - 8 : x;
    const ly = p.side === 'b' ? y - 8 : y + 4;
    const anchor = p.side === 'l' ? 'start' : p.side === 'r' ? 'end' : 'middle';
    s += `<g class="pin${p.back ? ' back' : ''}" data-pin="${esc(part.id + '.' + name)}"><circle cx="${x}" cy="${y}" r="7" class="hit"/><circle cx="${x}" cy="${y}" r="4.2" class="pad"/>` +
      `<text x="${lx}" y="${ly}" text-anchor="${anchor}" class="pinlabel">${esc(name)}</text></g>`;
  }
  return s;
}

/* Body drawings. Each returns SVG for a part at its own origin. */
const BODY = {
  xiao: p => `<rect class="pcb blue" width="150" height="220" rx="10"/>
    <rect x="52" y="-10" width="46" height="24" rx="5" class="usb"/><text x="75" y="7" class="tiny" text-anchor="middle">USB-C</text>
    <rect x="48" y="78" width="54" height="50" rx="4" class="chip"/><text x="75" y="101" class="tiny" text-anchor="middle">ESP32</text><text x="75" y="114" class="tiny" text-anchor="middle">-S3</text>
    <circle cx="124" cy="26" r="5" class="led" data-led="${esc(p.board || p.id)}"/><text x="112" y="30" class="tiny dim" text-anchor="end">LED 21</text>
    <rect x="34" y="182" width="82" height="22" rx="4" class="backpads"/><text x="75" y="197" class="tiny dim" text-anchor="middle">underside</text>
    <text x="75" y="-16" class="plabel" text-anchor="middle">${esc(p.label || 'XIAO')}</text>
    <text x="75" y="240" class="tiny dim" text-anchor="middle">BAT− is the pad nearer USB [DS]</text>`,
  lilygo: p => `<rect class="pcb black" width="200" height="290" rx="10"/>
    <rect x="18" y="30" width="96" height="70" rx="4" class="chip"/><text x="66" y="62" class="tiny" text-anchor="middle">SIM7600</text><text x="66" y="76" class="tiny dim" text-anchor="middle">modem</text>
    <rect x="18" y="118" width="96" height="64" rx="4" class="chip"/><text x="66" y="148" class="tiny" text-anchor="middle">ESP32</text><text x="66" y="162" class="tiny dim" text-anchor="middle">WROVER</text>
    <rect x="14" y="200" width="120" height="74" rx="18" class="cell"/><text x="74" y="236" class="tiny" text-anchor="middle">18650</text><text x="74" y="250" class="tiny dim" text-anchor="middle">behind the protection</text>
    <text x="100" y="-16" class="plabel" text-anchor="middle">${esc(p.label || 'LILYGO')}</text>
    <text x="196" y="44" class="tiny dim" text-anchor="end">header as drawn: not checked (Q2)</text>`,
  hcsr501: p => `<rect class="pcb green" width="130" height="118" rx="8"/>
    <circle cx="65" cy="54" r="34" class="dome"/><circle cx="65" cy="54" r="34" class="domeline"/>
    <circle cx="16" cy="22" r="7" class="pot" data-pot="sens"/><circle cx="114" cy="22" r="7" class="pot" data-pot="delay"/>
    <text x="16" y="44" class="tiny dim" text-anchor="middle">sens</text><text x="114" y="44" class="tiny dim" text-anchor="middle">time</text>
    <circle cx="65" cy="54" r="6" class="outled" data-out="${esc(p.id)}"/>
    <text x="65" y="-16" class="plabel" text-anchor="middle">${esc(p.label || 'HC-SR501')}</text>
    <text x="65" y="136" class="tiny dim" text-anchor="middle">labels under the lens cap</text>`,
  tps22918: p => `<rect class="ic" width="120" height="92" rx="6"/><text x="60" y="50" class="tiny" text-anchor="middle">TPS22918</text><text x="60" y="-10" class="plabel" text-anchor="middle">${esc(p.label || '')}</text>`,
  bat54c: p => `<rect class="ic" width="90" height="64" rx="6"/><path d="M28 18 H50 M28 46 H50 M50 18 V46 M50 32 H62" class="sym"/><path d="M50 26 l10 6 l-10 6 z" class="symf"/><text x="45" y="-10" class="plabel" text-anchor="middle">${esc(p.label || 'BAT54C')}</text>`,
  diode: p => `<rect class="body" width="92" height="30" rx="8"/><rect x="66" y="0" width="7" height="30" class="stripe"/><path d="M32 15 h28 M36 7 v16 l18 -8 z" class="sym"/><text x="46" y="-8" class="plabel" text-anchor="middle">${esc(p.label || 'diode')}</text>`,
  resistor: p => `<rect class="body res" width="100" height="28" rx="12"/><text x="50" y="18" class="tiny ink" text-anchor="middle">${esc(SP.fmtOhms((p.props || {}).ohms || 0))}</text>`,
  cap: p => `<rect class="body cap" width="74" height="54" rx="10"/><rect x="58" y="0" width="12" height="54" rx="4" class="stripe"/><text x="34" y="32" class="tiny" text-anchor="middle">${esc(p.label || 'cap')}</text><text x="12" y="16" class="tiny">+</text><text x="64" y="70" class="tiny dim" text-anchor="middle">− stripe</text>`,
  fuse: p => `<rect class="body fuse" width="96" height="28" rx="6"/><path d="M14 14 Q30 4 48 14 T82 14" class="sym"/><text x="48" y="-8" class="plabel" text-anchor="middle">${esc(p.label || 'fuse')}</text>`,
  sw: p => `<rect class="body" width="70" height="30" rx="6"/>`,
};

UI.partSVG = part => `<g class="part ${part.type}" data-part="${esc(part.id)}" transform="translate(${part.x},${part.y})">${BODY[part.type](part)}${pinDots(part)}</g>`;

/* Wire colour by what it carries. */
UI.wireClass = (a, b) => {
  const k = (a + ' ' + b).toUpperCase();
  if (/\.GND\b|\.BAT-|\.-(\s|$)|C_FEED\.-/.test(k)) return 'w-gnd';
  if (/VBAT|VIN\b|VOUT|BAT\+|\.VCC|3V3|5V|F1\.|R_FEED\.2|\.\+/.test(k)) return 'w-pwr';
  if (/D3|A2|\.ON\b|\.K\b|R_ON/.test(k)) return 'w-hold';
  if (/D4|IO39|DW1|R_W/.test(k)) return 'w-wake';
  return 'w-sig';
};
})(typeof globalThis !== 'undefined' ? globalThis : this);
