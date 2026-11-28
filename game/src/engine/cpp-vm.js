/* Night Shift — runtime memory and VM helpers for the C++ interpreter.
   Memory is byte-addressed and split into regions like the chip's own map, so a bad pointer
   crashes the way it does on an ESP32 (LoadProhibited / StoreProhibited). */
(function (G) {
'use strict';
const SP = G.SP = G.SP || {};

class Fault extends Error {
  constructor(kind, detail, extra) { super(kind + (detail ? ': ' + detail : '')); this.kind = kind; this.detail = detail || ''; Object.assign(this, extra || {}); }
}
SP.Fault = Fault;

class Memory {
  constructor(regions) {
    this.regions = regions.map(r => Object.assign({}, r, { end: r.base + r.size }));
    this.pages = new Map();
    this.lastR = null; this.lastK = -1; this.lastP = null;
  }
  region(a) {
    for (const r of this.regions) if (a >= r.base && a < r.end) return r;
    return null;
  }
  check(a, n, write) {
    let r = this.lastR;
    if (r === null || a < r.base || a + n > r.end) {
      r = this.region(a);
      if (!r || a + n > r.end) throw new Fault(write ? 'StoreProhibited' : 'LoadProhibited', 'address 0x' + (a >>> 0).toString(16).padStart(8, '0'), { addr: a });
      this.lastR = r;
    }
    if (write && r.ro) throw new Fault('StoreProhibited', 'write to read-only memory at 0x' + (a >>> 0).toString(16).padStart(8, '0') + ' (string literals live in flash)', { addr: a });
    return r;
  }
  page(a) {
    const k = Math.floor(a / 65536);
    if (k === this.lastK) return this.lastP;
    let p = this.pages.get(k);
    if (!p) { p = new Uint8Array(65536); this.pages.set(k, p); }
    this.lastK = k; this.lastP = p;
    return p;
  }
  u8(a) { this.check(a, 1); return this.page(a)[a % 65536]; }
  w8(a, v) { this.check(a, 1, true); this.page(a)[a % 65536] = v & 255; }
  rawGet(a) { return this.page(a)[a % 65536]; }
  rawSet(a, v) { this.page(a)[a % 65536] = v & 255; }
  bytes(a, n) {
    if (n <= 0) return new Uint8Array(0);
    this.check(a, n);
    const out = new Uint8Array(n);
    const off = a % 65536;
    if (off + n <= 65536) { out.set(this.page(a).subarray(off, off + n)); return out; }
    for (let i = 0; i < n; i++) out[i] = this.rawGet(a + i);
    return out;
  }
  setBytes(a, src, raw) {
    const n = src.length;
    if (n <= 0) return;
    if (!raw) this.check(a, n, true);
    const off = a % 65536;
    if (off + n <= 65536) { this.page(a).set(src, off); return; }
    for (let i = 0; i < n; i++) this.rawSet(a + i, src[i]);
  }
  read(a, size, signed, isFloat) {
    this.check(a, size);
    const off = a % 65536;
    if (!isFloat && size <= 4 && off + size <= 65536) {
      const p = this.page(a);
      if (size === 1) { const v = p[off]; return signed ? (v << 24) >> 24 : v; }
      if (size === 2) { const v = p[off] | (p[off + 1] << 8); return signed ? (v << 16) >> 16 : v; }
      const v = p[off] | (p[off + 1] << 8) | (p[off + 2] << 16) | (p[off + 3] << 24);
      return signed ? v : v >>> 0;
    }
    let dv;
    if (off + size <= 65536) { const p = this.page(a); dv = new DataView(p.buffer, off, size); }
    else dv = new DataView(this.bytes(a, size).buffer);
    if (isFloat) return size === 4 ? dv.getFloat32(0, true) : dv.getFloat64(0, true);
    switch (size) {
      case 1: return signed ? dv.getInt8(0) : dv.getUint8(0);
      case 2: return signed ? dv.getInt16(0, true) : dv.getUint16(0, true);
      case 4: return signed ? dv.getInt32(0, true) : dv.getUint32(0, true);
      case 8: return signed ? dv.getBigInt64(0, true) : dv.getBigUint64(0, true);
    }
    throw new Error('bad read size ' + size);
  }
  write(a, size, v, isFloat, raw) {
    if (!raw) this.check(a, size, true);
    const off = a % 65536;
    if (!isFloat && size <= 4 && off + size <= 65536) {
      const p = this.page(a);
      const x = typeof v === 'bigint' ? Number(BigInt.asUintN(32, v)) : (v >>> 0);
      p[off] = x & 255;
      if (size > 1) { p[off + 1] = (x >>> 8) & 255; if (size > 2) { p[off + 2] = (x >>> 16) & 255; p[off + 3] = (x >>> 24) & 255; } }
      return;
    }
    const buf = new DataView(new ArrayBuffer(size));
    if (isFloat) { if (size === 4) buf.setFloat32(0, v, true); else buf.setFloat64(0, v, true); }
    else switch (size) {
      case 1: buf.setUint8(0, Number(v) & 255); break;
      case 2: buf.setUint16(0, Number(v) & 0xffff, true); break;
      case 4: buf.setUint32(0, Number(BigInt.asUintN(32, BigInt(typeof v === 'bigint' ? v : Math.trunc(v)))), true); break;
      case 8: buf.setBigUint64(0, BigInt.asUintN(64, typeof v === 'bigint' ? v : BigInt(Math.trunc(v))), true); break;
    }
    this.setBytes(a, new Uint8Array(buf.buffer), true);
  }
  cstr(a, max) {
    max = max || 4096;
    const out = [];
    for (let i = 0; i < max; i++) { const b = this.u8(a + i); if (b === 0) break; out.push(b); }
    return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(out));
  }
  fill(a, n, v) { this.check(a, n, true); for (let i = 0; i < n; i++) this.rawSet(a + i, v); }
  copy(dst, src, n) { if (n <= 0) return; const b = this.bytes(src, n); this.setBytes(dst, b); }
  clearExcept(keep) {
    for (const k of Array.from(this.pages.keys())) {
      const base = k * 65536;
      if (!keep.some(r => base + 65536 > r.base && base < r.base + r.size)) this.pages.delete(k);
    }
  }
}
SP.Memory = Memory;

/* First-fit heap with a free list. Each block carries an 8-byte header (size, magic). */
class Heap {
  constructor(mem, base, size, name) { this.mem = mem; this.base = base; this.size = size; this.name = name; this.blocks = [{ a: base, n: size, free: true }]; this.used = 0; }
  alloc(n) {
    n = Math.max(8, Math.ceil(n / 8) * 8);
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      if (b.free && b.n >= n) {
        if (b.n > n + 16) this.blocks.splice(i + 1, 0, { a: b.a + n, n: b.n - n, free: true });
        b.n = n; b.free = false; this.used += n;
        return b.a;
      }
    }
    return 0;
  }
  free(a) {
    const i = this.blocks.findIndex(b => b.a === a && !b.free);
    if (i < 0) return false;
    const b = this.blocks[i];
    b.free = true; this.used -= b.n;
    const nx = this.blocks[i + 1];
    if (nx && nx.free) { b.n += nx.n; this.blocks.splice(i + 1, 1); }
    const pv = this.blocks[i - 1];
    if (pv && pv.free) { pv.n += b.n; this.blocks.splice(i, 1); }
    return true;
  }
  owns(a) { return a >= this.base && a < this.base + this.size; }
  freeBytes() { return this.size - this.used; }
}
SP.Heap = Heap;

/* Seeded PRNG so a run is repeatable (garbage in uninitialised memory, radio loss, noise). */
function rng(seed) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
SP.rng = rng;

/* ---------- printf-family formatting, shared by Serial.printf, snprintf, String ---------- */
function formatC(vm, fmt, args) {
  let out = '', ai = 0;
  const next = () => args[ai++];
  for (let i = 0; i < fmt.length; i++) {
    const c = fmt[i];
    if (c !== '%') { out += c; continue; }
    if (fmt[i + 1] === '%') { out += '%'; i++; continue; }
    const m = /^([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+))?(hh|h|ll|l|z|j|t|L)?([diuoxXcspfFeEgGa])/.exec(fmt.slice(i + 1));
    if (!m) { out += c; continue; }
    i += m[0].length;
    const flags = m[1] || '';
    let width = m[2] === '*' ? Number(val(next())) : (m[2] ? parseInt(m[2], 10) : 0);
    let prec = m[3] === '*' ? Number(val(next())) : (m[3] !== undefined ? parseInt(m[3], 10) : null);
    const len = m[4] || '', conv = m[5];
    const a = next();
    let s;
    if (a === undefined) { s = ''; vm && vm.warn && vm.warn('printf: missing argument for %' + conv); }
    else switch (conv) {
      case 'd': case 'i': { let v = intOf(a, len, true); s = String(v); if (v >= 0 && flags.includes('+')) s = '+' + s; else if (v >= 0 && flags.includes(' ')) s = ' ' + s; break; }
      case 'u': s = String(intOf(a, len, false)); break;
      case 'x': case 'X': { const v = intOf(a, len, false); s = (typeof v === 'bigint' ? v : v >>> 0).toString(16); if (conv === 'X') s = s.toUpperCase(); if (flags.includes('#') && v) s = (conv === 'X' ? '0X' : '0x') + s; break; }
      case 'o': s = intOf(a, len, false).toString(8); break;
      case 'c': s = String.fromCharCode(Number(val(a)) & 255); break;
      case 'p': s = '0x' + (Number(val(a)) >>> 0).toString(16); break;
      case 's': {
        if (a.isString) s = a.v;
        else if (a.ptr) s = Number(a.v) === 0 ? '(null)' : vm.mem.cstr(Number(a.v), prec !== null ? prec : 4096);
        else s = String(val(a));
        if (prec !== null) s = s.slice(0, prec);
        break;
      }
      case 'f': case 'F': s = Number(val(a)).toFixed(prec === null ? 6 : prec); if (flags.includes('+') && Number(val(a)) >= 0) s = '+' + s; break;
      case 'e': case 'E': s = Number(val(a)).toExponential(prec === null ? 6 : prec).replace(/e([+-])(\d)$/, 'e$10$2'); if (conv === 'E') s = s.toUpperCase(); break;
      case 'g': case 'G': { const v = Number(val(a)); s = String(parseFloat(v.toPrecision(prec === null ? 6 : (prec || 1)))); break; }
      default: s = '';
    }
    if (prec !== null && 'diuxXo'.includes(conv)) { const neg = s[0] === '-'; let d = neg ? s.slice(1) : s; while (d.length < prec) d = '0' + d; s = (neg ? '-' : '') + d; }
    if (width && s.length < width) {
      if (flags.includes('-')) s = s.padEnd(width);
      else if (flags.includes('0') && prec === null && 'diuxXofFeEgG'.includes(conv)) { const neg = /^[-+]/.test(s); s = neg ? s[0] + s.slice(1).padStart(width - 1, '0') : s.padStart(width, '0'); }
      else s = s.padStart(width);
    }
    out += s;
  }
  return out;
  function val(a) { return a && typeof a === 'object' && 'v' in a ? a.v : a; }
  function intOf(a, len, signed) {
    let v = val(a);
    if (typeof v === 'number' && !Number.isInteger(v)) v = Math.trunc(v);
    const size = (a && a.size) || 4;
    if (typeof v === 'bigint') return signed ? BigInt.asIntN(64, v) : BigInt.asUintN(64, v);
    if (len === 'll' || size === 8) { const b = BigInt(v); return signed ? BigInt.asIntN(64, b) : BigInt.asUintN(64, b); }
    if (len === 'hh') return signed ? (v << 24 >> 24) : (v & 255);
    if (len === 'h') return signed ? (v << 16 >> 16) : (v & 0xffff);
    return signed ? (v | 0) : (v >>> 0);
  }
}
SP.formatC = formatC;

/* sscanf for %d %u %x %s %c with literal text. Returns the list of parsed values. */
function scanC(input, fmt) {
  const vals = [];
  let i = 0;
  for (let f = 0; f < fmt.length; f++) {
    const c = fmt[f];
    if (/\s/.test(c)) { while (i < input.length && /\s/.test(input[i])) i++; continue; }
    if (c !== '%') { if (input[i] !== c) return vals; i++; continue; }
    const m = /^(\d+)?(hh|h|ll|l)?([duxsci])/.exec(fmt.slice(f + 1));
    if (!m) return vals;
    f += m[0].length;
    const conv = m[3];
    if (conv !== 'c') while (i < input.length && /\s/.test(input[i])) i++;
    if (conv === 'd' || conv === 'i' || conv === 'u') {
      const r = /^[-+]?\d+/.exec(input.slice(i)); if (!r) return vals;
      vals.push({ conv, v: parseInt(r[0], 10) }); i += r[0].length;
    } else if (conv === 'x') {
      const r = /^(0[xX])?[0-9a-fA-F]+/.exec(input.slice(i)); if (!r) return vals;
      vals.push({ conv, v: parseInt(r[0], 16) }); i += r[0].length;
    } else if (conv === 's') {
      const r = /^\S+/.exec(input.slice(i)); if (!r) return vals;
      const w = m[1] ? parseInt(m[1], 10) : r[0].length;
      vals.push({ conv, v: r[0].slice(0, w) }); i += Math.min(w, r[0].length);
    } else if (conv === 'c') {
      if (i >= input.length) return vals;
      vals.push({ conv, v: input.charCodeAt(i) }); i++;
    }
  }
  return vals;
}
SP.scanC = scanC;
})(typeof globalThis !== 'undefined' ? globalThis : this);
