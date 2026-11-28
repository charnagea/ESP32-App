/* Night Shift — semantic analysis and closure compiler for the C++ subset.
   Type-checks the sketch (GCC-style messages) and turns it into JS closures.
   Expressions without calls compile to plain functions; anything that may block
   (user functions, delay(), waiting for the radio) compiles to a generator, so the
   board can pause it while simulated time passes. */
(function (G) {
'use strict';
const SP = G.SP;
const { T, CompileError, typeStr, sameType, isInt, isArith, ptrT, arrT, funcT, qual, unqual } = SP;
const SIG_BREAK = 1, SIG_CONT = 2, SIG_RET = 3;

const cn = t => t.canon;
function intInfo(t) { let c = t.canon; if (c.k === 'enum') c = c.base.canon; return c; }
const isFloatT = t => t.canon.k === 'float';
const isPtrT = t => t.canon.k === 'ptr';
const isArrT = t => t.canon.k === 'arr';
const isStructT = t => t.canon.k === 'struct';
const isClassT = t => t.canon.k === 'class';
const isStringT = t => t.canon.k === 'class' && t.canon.name === 'String';
const isVoidT = t => t.canon.k === 'void';
const isFuncT = t => t.canon.k === 'func';
const isEnumT = t => t.canon.k === 'enum';
const isBoolT = t => t.canon.k === 'int' && t.canon.isBool;
const isNullT = t => t.canon.k === 'nullptr';
const fnPtrTarget = t => (isPtrT(t) && isFuncT(t.canon.to)) ? t.canon.to.canon : null;

function promote(t) { const c = t.canon; if (c.k === 'enum') return promote(c.base); if (c.k === 'int' && c.size < 4) return T.int; return c; }
function usual(a, b) {
  const A = promote(a), B = promote(b);
  if (A.k === 'float' || B.k === 'float') return (A.size === 8 || B.size === 8) ? T.double : T.float;
  if (A.size === 8 || B.size === 8) {
    if (A.size === B.size) return (!A.signed || !B.signed) ? T.ullong : T.llong;
    return A.size === 8 ? A : B;
  }
  const lng = /long/.test(A.name) || /long/.test(B.name);
  if (!A.signed || !B.signed) return lng ? T.ulong : T.uint;
  return lng ? T.long : T.int;
}
function wrapper(t) {
  const c = intInfo(t);
  if (c.isBool) return v => ((typeof v === 'bigint' ? v !== 0n : v !== 0) ? 1 : 0);
  if (c.size === 8) return c.signed ? (v => BigInt.asIntN(64, typeof v === 'bigint' ? v : BigInt(Math.trunc(v)))) : (v => BigInt.asUintN(64, typeof v === 'bigint' ? v : BigInt(Math.trunc(v))));
  const toN = v => (typeof v === 'bigint' ? Number(BigInt.asIntN(32, v)) : (Number.isFinite(v) ? Math.trunc(v) : 0));
  if (c.size === 1) return c.signed ? (v => toN(v) << 24 >> 24) : (v => toN(v) & 255);
  if (c.size === 2) return c.signed ? (v => toN(v) << 16 >> 16) : (v => toN(v) & 0xffff);
  return c.signed ? (v => toN(v) | 0) : (v => toN(v) >>> 0);
}
SP.wrapper = wrapper;

/* ---- compiled-node helpers: {ty, sync, f, lv} ---- */
const S = (ty, f, x) => Object.assign({ ty, sync: true, f, lv: false }, x || {});
const GN = (ty, f, x) => Object.assign({ ty, sync: false, f, lv: false }, x || {});
function gen(c) { if (!c.sync) return c.f; const f = c.f; return function* (fr) { return f(fr); }; }
function tagOf(...cs) { for (const c of cs) if (c && c.readsGlobalNonVolatile) return { readsGlobalNonVolatile: c.readsGlobalNonVolatile }; return null; }
function map1(c, ty, op, x) {
  const tag = tagOf(c);
  if (c.sync) { const f = c.f; return S(ty, fr => op(f(fr), fr), Object.assign({}, tag, x)); }
  const g = c.f; return GN(ty, function* (fr) { return op(yield* g(fr), fr); }, Object.assign({}, tag, x));
}
function map2(a, b, ty, op, x) {
  const tag = tagOf(a, b);
  if (a.sync && b.sync) { const fa = a.f, fb = b.f; return S(ty, fr => op(fa(fr), fb(fr)), Object.assign({}, tag, x)); }
  const ga = gen(a), gb = gen(b);
  return GN(ty, function* (fr) { const u = yield* ga(fr); const v = yield* gb(fr); return op(u, v); }, Object.assign({}, tag, x));
}

class Compiler {
  constructor(vm, sys, board) {
    this.vm = vm;
    this.sys = sys;          // { env, symbols: Map name -> {kind, header, ...}, impl, classes, objects }
    this.board = board || {};
    this.warnings = [];
    this.globals = new Map();
    this.funcs = new Map();
    this.funcList = [];
    this.inits = [];
    this.strLits = new Map();
    this.layout = vm.layout;
    this.dataCur = this.layout.data.base;
    this.rtcCur = this.layout.rtc.base;
    this.roCur = this.layout.rodata.base;
    this.rodata = [];
    this.headers = new Set();
    this.declIndex = 0;
    this.fn = null;
  }
  warn(msg, at) { this.warnings.push(new CompileError(msg, at, 'warning')); }
  err(msg, at) { throw new CompileError(msg, at); }

  /* ---------- storage ---------- */
  allocData(t, rtc, at) {
    const size = Math.max(1, t.size), align = Math.max(1, Math.min(8, t.align || 1));
    if (rtc) {
      this.rtcCur = Math.ceil(this.rtcCur / align) * align;
      const a = this.rtcCur; this.rtcCur += size;
      if (this.rtcCur > this.layout.rtc.base + this.layout.rtc.size) this.err(`RTC memory overflow: RTC_DATA_ATTR data is larger than the ${this.layout.rtc.size} bytes of RTC slow memory`, at);
      return a;
    }
    this.dataCur = Math.ceil(this.dataCur / align) * align;
    const a = this.dataCur; this.dataCur += size;
    if (this.dataCur > this.layout.data.base + this.layout.data.size) this.err(`region 'dram0_0_seg' overflowed: global variables do not fit in RAM`, at);
    return a;
  }
  strLit(bytes) {
    const key = bytes.join(',');
    let a = this.strLits.get(key);
    if (a === undefined) {
      a = this.roCur; this.roCur += bytes.length + 1;
      this.rodata.push({ addr: a, bytes: Uint8Array.from([...bytes, 0]) });
      this.strLits.set(key, a);
    }
    return a;
  }

  /* ---------- symbol lookup ---------- */
  lookup(name, at, quiet) {
    if (this.fn) {
      for (let s = this.fn.scope; s; s = s.parent) { const v = s.vars.get(name); if (v) return v; }
    }
    const g = this.globals.get(name);
    if (g && (!this.fn || g.index < this.fn.index || g.always)) return g;
    let f = this.funcs.get(name);
    if (f) {
      /* The Arduino IDE makes no prototype for a function with default arguments in a .ino
         file (checked in CI with esp32 core 3.3.8), so it is unknown above its definition. */
      const here = this.fn ? this.fn.index : this.declIndex;
      const seen = f.filter(fi => !fi.hiddenUntil || here === undefined || here >= fi.hiddenUntil);
      if (seen.length) return { k: 'func', name, list: seen };
      f = null;
    }
    if (this.userEnv && !this.sys.symbols.has(name)) {
      const ec = this.userEnv.enumConsts.get(name);
      if (ec) return { k: 'const', type: ec.type, value: ec.value };
    }
    const s = this.sys.symbols.get(name);
    if (s) {
      if (s.header && !this.headerOk(s.header)) {
        if (quiet) return null;
        this.err(`'${name}' was not declared in this scope; did you forget '#include <${s.headerFile || s.header}>'?`, at);
      }
      if (s.boards && !s.boards.includes(this.board.model)) {
        if (quiet) return null;
        this.err(`'${name}' was not declared in this scope (it does not exist on the ${this.board.chipName})`, at);
      }
      if (s.k === 'unavailable') { if (quiet) return null; this.err(s.msg, at); }
      return s;
    }
    if (g) {
      if (quiet) return null;
      this.err(`'${name}' was not declared in this scope (it is declared further down the file — move its declaration above this function)`, at);
    }
    if (quiet) return null;
    const hint = this.sys.hints && this.sys.hints[name];
    this.err(`'${name}' was not declared in this scope` + (hint ? `; ${hint}` : ''), at);
  }
  headerOk(h) { return h === 'core' || this.headers.has(h); }

  /* ---------- loads and stores ---------- */
  load(t) {
    const vm = this.vm;
    let c = t.canon; if (c.k === 'enum') c = c.base.canon;
    if (c.k === 'int') { const sz = c.size, sg = c.signed; if (c.isBool) return a => (vm.mem.read(a, 1, false) ? 1 : 0); return a => vm.mem.read(a, sz, sg); }
    if (c.k === 'float') { const sz = c.size; return a => vm.mem.read(a, sz, false, true); }
    if (c.k === 'ptr' || c.k === 'nullptr') return a => vm.mem.read(a, 4, false);
    if (c.k === 'struct' || c.k === 'arr') return a => a;
    if (c.k === 'class') { const cls = c; return a => vm.objGet(a, cls); }
    throw new Error('load ' + c.k);
  }
  store(t) {
    const vm = this.vm;
    let c = t.canon; if (c.k === 'enum') c = c.base.canon;
    if (c.k === 'int') { const sz = c.size; if (c.isBool) return (a, v) => vm.mem.write(a, 1, v ? 1 : 0); return (a, v) => vm.mem.write(a, sz, v); }
    if (c.k === 'float') { const sz = c.size; return (a, v) => vm.mem.write(a, sz, v, true); }
    if (c.k === 'ptr' || c.k === 'nullptr') return (a, v) => vm.mem.write(a, 4, v);
    if (c.k === 'struct' || c.k === 'arr') { const n = c.size; return (a, src) => { if (a !== src) vm.mem.copy(a, src, n); }; }
    if (c.k === 'class') { const cls = c; return (a, v) => vm.objSet(a, cls, v); }
    throw new Error('store ' + c.k);
  }

  /* ---------- rvalues and conversions ---------- */
  R(c) {
    if (!c.lv) return c;
    const t = c.ty, k = t.canon.k;
    if (k === 'arr') return Object.assign(map1(c, ptrT(t.canon.of), a => a), { decayedFrom: t, srcLv: c });
    if (k === 'func') return c;
    const ld = this.load(t);
    const r = Object.assign(map1(c, unqual(t), ld), { srcLv: c, isVolatile: !!t.isVolatile });
    if (c.globalSym && !t.isVolatile && !c.globalSym.rtc && (k === 'int' || k === 'enum' || k === 'float' || k === 'ptr')) r.readsGlobalNonVolatile = c.globalSym;
    return r;
  }
  isNull(c) { return isNullT(c.ty) || (c.cval === 0 && isInt(c.ty) && c.isLit); }
  canConvert(c, to, explicit) {
    const from = c.ty;
    const F = from.canon, Tt = to.canon;
    const fk = F.k === 'enum' ? 'int' : F.k, tk = Tt.k === 'enum' ? 'enum' : Tt.k;
    if (tk === 'int' || tk === 'float') {
      if (fk === 'int' || fk === 'float') return true;
      if ((fk === 'ptr' || fk === 'nullptr' || fk === 'arr' || fk === 'func') && (Tt.isBool || explicit)) return true;
      if (fk === 'class' && Tt.isBool && F.spec && F.spec.toBool) return true;
      return false;
    }
    if (tk === 'enum') {
      if (F === Tt) return true;
      if (explicit && (fk === 'int' || fk === 'float')) return true;
      return false;
    }
    if (tk === 'ptr') {
      if (this.isNull(c)) return true;
      if (explicit && (fk === 'int' || fk === 'ptr' || fk === 'arr')) return true;
      let src = null;
      if (fk === 'ptr') src = F.to; else if (fk === 'arr') src = F.of; else if (fk === 'func') { return Tt.to.canon.k === 'func' && sameType(F, Tt.to.canon); }
      if (!src) return false;
      const dst = Tt.to;
      if (src.isConst && !dst.isConst && !explicit) return false;
      if (dst.canon.k === 'void') return true;
      if (Tt.to.canon.k === 'func' && src.canon.k === 'func') return sameType(src, dst);
      if (explicit) return true;
      return sameType(unqual(src), unqual(dst)) || (src.canon === dst.canon);
    }
    if (tk === 'struct') return F === Tt;
    if (tk === 'class') {
      if (F === Tt) return true;
      return !!(Tt.spec && Tt.spec.convertFrom && Tt.spec.convertFrom(from, c));
    }
    if (tk === 'void') return explicit;
    return false;
  }
  conv(c, to, at, explicit, ctx) {
    if (!c.lv && c.ty === to) return c;
    const isLvArr = c.lv && isArrT(c.ty);
    c = this.R(c);
    const from = c.ty;
    if (sameType(from, to) && !(isFuncT(from)) && !isStructT(to) && !isClassT(to)) return Object.assign({}, c, { ty: to });
    if (!this.canConvert(c, to, explicit)) {
      if (isVoidT(from)) this.err(`void value not ignored as it ought to be`, at);
      const toName = to.isAlias && to.canon.k === 'ptr' && to.canon.to.canon.k === 'func' ? `'${to.name}' {aka '${typeStr(to.canon)}'}` : `'${typeStr(to)}'`;
      const fromName = isFuncT(from) ? `'${typeStr(from)}'` : `'${typeStr(isLvArr ? from : from)}'`;
      if (isPtrT(to) && (isPtrT(from) || isArrT(from)) && !explicit) this.err(`cannot convert ${fromName} to ${toName}${ctx ? ' ' + ctx : ''}`, at);
      if (isEnumT(to) && isInt(from)) this.err(`invalid conversion from ${fromName} to ${toName} [-fpermissive] (cast it: (${typeStr(to)})value)`, at);
      if (isPtrT(from) && isInt(to) && !explicit) this.err(`invalid conversion from ${fromName} to ${toName} [-fpermissive]`, at);
      if (isInt(from) && isPtrT(to)) this.err(`invalid conversion from ${fromName} to ${toName} [-fpermissive]`, at);
      if (isClassT(from) && !isClassT(to)) this.err(`cannot convert ${fromName} to ${toName}${isStringT(from) && isPtrT(to) ? ' (use .c_str() to get a const char*)' : ''}`, at);
      this.err(`cannot convert ${fromName} to ${toName}${ctx ? ' ' + ctx : ''}`, at);
    }
    const F = from.canon, Tt = to.canon;
    if (Tt.k === 'class') {
      const spec = Tt.spec;
      if (F === Tt) return Object.assign({}, c, { ty: to });
      const fromT = from, vm = this.vm;
      return map1(c, to, v => spec.convertValue(vm, v, fromT), { cls: Tt });
    }
    if (Tt.k === 'struct') return Object.assign({}, c, { ty: to });
    const fk = F.k === 'enum' ? 'int' : F.k;
    const tk = Tt.k === 'enum' ? 'int' : Tt.k;
    if (tk === 'void') return map1(c, to, () => undefined);
    if (tk === 'int') {
      const W = wrapper(to);
      if (intInfo(to).isBool) {
        if (fk === 'class') { const spec = F.spec, vm = this.vm; return map1(c, to, v => (spec.toBool(vm, v) ? 1 : 0)); }
        return map1(c, to, v => ((typeof v === 'bigint' ? v !== 0n : v !== 0) ? 1 : 0), { cval: c.cval !== undefined ? (Number(c.cval) !== 0 ? 1 : 0) : undefined });
      }
      if (fk === 'int') {
        const fi = intInfo(from), ti = intInfo(to);
        if (fi.size === ti.size && fi.signed === ti.signed) return Object.assign({}, c, { ty: to });
        const cv = c.cval !== undefined ? W(c.cval) : undefined;
        return map1(c, to, W, { cval: cv, isLit: c.isLit });
      }
      if (fk === 'float') return map1(c, to, v => W(Number.isFinite(v) ? Math.trunc(v) : 0), { cval: c.cval !== undefined ? W(Math.trunc(c.cval)) : undefined });
      return map1(c, to, W);
    }
    if (tk === 'float') {
      const fr = Tt.size === 4 ? Math.fround : (x => x);
      if (fk === 'int') return map1(c, to, v => fr(Number(v)), { cval: c.cval !== undefined ? fr(Number(c.cval)) : undefined });
      if (fk === 'float') return Tt.size === F.size ? Object.assign({}, c, { ty: to }) : map1(c, to, fr, { cval: c.cval !== undefined ? fr(c.cval) : undefined });
    }
    if (tk === 'ptr') {
      if (fk === 'int') return map1(c, to, v => Number(BigInt.asUintN(32, BigInt(typeof v === 'bigint' ? v : Math.trunc(v)))));
      if (fk === 'nullptr') return map1(c, to, () => 0);
      if (fk === 'func') return Object.assign({}, c, { ty: to });
      return Object.assign({}, c, { ty: to });
    }
    return Object.assign({}, c, { ty: to });
  }
  cond(c, at) {
    c = this.R(c);
    if (isClassT(c.ty)) return this.conv(c, T.bool, at);
    if (!(isArith(c.ty) || isPtrT(c.ty) || isNullT(c.ty))) this.err(`could not convert '${typeStr(c.ty)}' to 'bool'`, at);
    return map1(c, T.bool, v => ((typeof v === 'bigint' ? v !== 0n : v !== 0) ? 1 : 0));
  }

  /* ---------- expressions ---------- */
  expr(n) {
    switch (n.k) {
      case 'num': return S(n.ty, () => n.v, { cval: n.v, isLit: true });
      case 'chr': return S(n.multi ? T.int : T.char, () => n.v, { cval: n.v, isLit: true });
      case 'bool': return S(T.bool, () => (n.v ? 1 : 0), { cval: n.v ? 1 : 0 });
      case 'nullptr': return S(T.nullptr, () => 0, { cval: 0 });
      case 'str': { const a = this.strLit(n.bytes); return S(arrT(qual(T.char, true), n.bytes.length + 1), () => a, { lv: true, isStrLit: true, strText: new TextDecoder().decode(Uint8Array.from(n.bytes)) }); }
      case 'id': return this.ident(n);
      case 'un': return this.unary(n);
      case 'bin': return this.binary(n);
      case 'asg': return this.assign(n);
      case 'cond': return this.ternary(n);
      case 'call': return this.call(n);
      case 'idx': return this.index(n);
      case 'mem': return this.member(n);
      case 'cast': return this.cast(n);
      case 'sizeofT': this.complete(n.ty, n.at); return S(this.sys.sizeT, () => n.ty.size, { cval: n.ty.size });
      case 'sizeofE': {
        const c = this.expr(n.e);
        if (isFuncT(c.ty)) this.err(`invalid application of 'sizeof' to a function type`, n.at);
        if (isClassT(c.ty)) return S(this.sys.sizeT, () => c.ty.canon.size, { cval: c.ty.canon.size });
        return S(this.sys.sizeT, () => c.ty.size, { cval: c.ty.size });
      }
      case 'offsetof': {
        const st = n.ty.canon;
        if (st.k !== 'struct') this.err(`offsetof needs a struct type`, n.at);
        const f = st.fields.find(x => x.name === n.field);
        if (!f) this.err(`'${typeStr(n.ty)}' has no member named '${n.field}'`, n.at);
        return S(this.sys.sizeT, () => f.offset, { cval: f.offset });
      }
      case 'comma': { const a = this.expr(n.l), b = this.R(this.expr(n.r)); return map2(this.R(a), b, b.ty, (x, y) => y); }
      case 'ctor': return this.construct(n);
      case 'init': this.err(`braced initializer list is not allowed here`, n.at);
    }
    this.err('unsupported expression', n.at);
  }
  complete(t, at) {
    if (t.canon.k === 'struct' && !t.canon.complete) this.err(`invalid use of incomplete type '${typeStr(t)}'`, at);
  }
  ident(n) {
    const s = this.lookup(n.name, n.at);
    const vm = this.vm;
    switch (s.k) {
      case 'local': {
        const off = s.offset;
        if (s.ref) { const ld = a => vm.mem.read(a, 4, false); return S(s.type, fr => ld(fr.base + off), { lv: true, refVar: s }); }
        return S(s.type, fr => fr.base + off, { lv: true, localVar: s });
      }
      case 'global': { const a = s.addr; return S(s.type, () => a, { lv: true, globalName: s.name, globalSym: s }); }
      case 'const': return S(s.type, () => s.value, { cval: s.value, isEnumConst: true });
      case 'func': return S(s.list[0].type, () => s.list[0].id, { funcSet: s.list, fnName: n.name });
      case 'bfunc': return S(s.type, () => 0, { builtin: s, fnName: n.name });
      case 'object': return S(s.type, () => s.addr, { lv: true, globalName: n.name, sysObj: s });
    }
    this.err(`'${n.name}' cannot be used here`, n.at);
  }
  unary(n) {
    const op = n.op, at = n.at;
    if (op === '&') {
      const c = this.expr(n.e);
      if (c.funcSet) { const f = c.funcSet[0]; return S(ptrT(f.type), () => f.id, { funcRef: f }); }
      if (c.builtin) this.err(`taking the address of built-in '${c.fnName}' is not supported`, at);
      if (!c.lv) this.err(`lvalue required as unary '&' operand`, at);
      if (c.sysObj) this.err(`taking the address of '${c.globalName}' is not supported by this simulator`, at);
      return Object.assign({}, c, { lv: false, ty: ptrT(c.ty), addrOf: c });
    }
    if (op === '*') {
      const c = this.R(this.expr(n.e));
      if (!isPtrT(c.ty)) this.err(`invalid type argument of unary '*' (have '${typeStr(c.ty)}')`, at);
      const to = c.ty.canon.to;
      if (isVoidT(to)) this.err(`'void*' is not a pointer-to-object type`, at);
      return Object.assign(map1(c, to, a => this.checkPtr(a)), { lv: true });
    }
    if (op === '++pre' || op === '--pre' || op === 'post++' || op === 'post--') {
      const c = this.expr(n.e);
      if (!c.lv) this.err(`lvalue required as ${op.includes('++') ? 'increment' : 'decrement'} operand`, at);
      this.checkWritable(c, at);
      const t = c.ty;
      const ld = this.load(t), st = this.store(t);
      const inc = op.includes('++') ? 1 : -1, post = op.startsWith('post');
      let step;
      if (isPtrT(t)) { const sz = Math.max(1, t.canon.to.size); step = v => (v + inc * sz) >>> 0; }
      else if (isFloatT(t)) { const fr = t.canon.size === 4 ? Math.fround : (x => x); step = v => fr(v + inc); }
      else if (isInt(t)) { const W = wrapper(t); step = v => W(typeof v === 'bigint' ? v + BigInt(inc) : v + inc); }
      else this.err(`no match for 'operator${op.includes('++') ? '++' : '--'}' (operand type is '${typeStr(t)}')`, at);
      return map1(c, unqual(t), a => { const o = ld(a), v = step(o); st(a, v); return post ? o : v; });
    }
    const c = this.R(this.expr(n.e));
    if (op === '!') {
      const b = this.cond(c, at);
      return map1(b, T.bool, v => (v ? 0 : 1), { cval: b.cval !== undefined ? (b.cval ? 0 : 1) : undefined });
    }
    if (!isArith(c.ty)) this.err(`wrong type argument to unary ${op === '~' ? 'complement' : op === '-' ? 'minus' : 'plus'}`, at);
    const pt = promote(c.ty);
    const cc = this.conv(c, pt, at);
    if (op === '+') return cc;
    if (op === '-') {
      if (pt.k === 'float') { const fr = pt.size === 4 ? Math.fround : (x => x); return map1(cc, pt, v => fr(-v), { cval: cc.cval !== undefined ? -cc.cval : undefined, isLit: c.isLit }); }
      const W = wrapper(pt);
      return map1(cc, pt, v => W(-v), { cval: cc.cval !== undefined ? W(-cc.cval) : undefined, isLit: c.isLit });
    }
    if (op === '~') {
      if (pt.k === 'float') this.err(`wrong type argument to bit-complement`, at);
      const W = wrapper(pt);
      return map1(cc, pt, v => W(typeof v === 'bigint' ? ~v : ~v), { cval: cc.cval !== undefined ? W(typeof cc.cval === 'bigint' ? ~cc.cval : ~cc.cval) : undefined });
    }
    this.err('unsupported unary operator ' + op, at);
  }
  checkPtr(a) {
    if (a === 0) throw new SP.Fault('LoadProhibited', 'null pointer dereference (address 0x00000000)', { addr: 0 });
    return a;
  }
  checkWritable(c, at) {
    if (c.ty.isConst) this.err(c.localVar || c.globalName ? `assignment of read-only variable '${(c.localVar && c.localVar.name) || c.globalName}'` : `assignment of read-only location`, at);
    if (c.isStrLit) this.err(`assignment of read-only location (a string literal)`, at);
    if (isArrT(c.ty)) this.err(`invalid array assignment (arrays cannot be assigned: copy them with memcpy)`, at);
  }
  arith(op, t, at) {
    const vm = this.vm;
    if (t.k === 'float') {
      const fr = t.size === 4 ? Math.fround : (x => x);
      switch (op) {
        case '+': return (a, b) => fr(a + b); case '-': return (a, b) => fr(a - b); case '*': return (a, b) => fr(a * b);
        case '/': return (a, b) => fr(a / b);
        case '%': case '&': case '|': case '^': case '<<': case '>>': this.err(`invalid operands of types '${typeStr(t)}' and '${typeStr(t)}' to binary 'operator${op}'`, at);
      }
    }
    const W = wrapper(t);
    const div0 = () => { throw new SP.Fault('IntegerDivideByZero', 'integer division by zero'); };
    if (t.size === 8) {
      switch (op) {
        case '+': return (a, b) => W(a + b); case '-': return (a, b) => W(a - b); case '*': return (a, b) => W(a * b);
        case '/': return (a, b) => (b === 0n ? div0() : W(a / b)); case '%': return (a, b) => (b === 0n ? div0() : W(a % b));
        case '&': return (a, b) => W(a & b); case '|': return (a, b) => W(a | b); case '^': return (a, b) => W(a ^ b);
        case '<<': return (a, b) => W(a << BigInt(Number(b) & 127)); case '>>': return (a, b) => W(a >> BigInt(Number(b) & 127));
      }
    }
    const signed = t.signed;
    switch (op) {
      case '+': return (a, b) => W(a + b); case '-': return (a, b) => W(a - b); case '*': return (a, b) => W(Math.imul(a, b));
      case '/': return (a, b) => (b === 0 ? div0() : W(Math.trunc(a / b))); case '%': return (a, b) => (b === 0 ? div0() : W(a % b));
      case '&': return (a, b) => W(a & b); case '|': return (a, b) => W(a | b); case '^': return (a, b) => W(a ^ b);
      case '<<': return (a, b) => { b = Number(b); if (b >= 32 || b < 0) { vm.warnOnce && vm.warnOnce('shift', 'left shift count >= width of type: result is undefined on the chip'); return 0; } return W(a << b); };
      case '>>': return signed ? ((a, b) => { b = Number(b); return W(a >> Math.min(31, b)); }) : ((a, b) => { b = Number(b); return b >= 32 ? 0 : W(a >>> b); });
    }
    this.err('bad operator ' + op, at);
  }
  binary(n) {
    const op = n.op, at = n.at;
    if (op === '&&' || op === '||') {
      const a = this.cond(this.expr(n.l), at), b = this.cond(this.expr(n.r), at);
      const and = op === '&&';
      const cv = (a.cval !== undefined && b.cval !== undefined) ? (and ? (a.cval && b.cval ? 1 : 0) : (a.cval || b.cval ? 1 : 0)) : undefined;
      if (a.sync && b.sync) { const fa = a.f, fb = b.f; return S(T.bool, and ? (fr => (fa(fr) && fb(fr) ? 1 : 0)) : (fr => (fa(fr) || fb(fr) ? 1 : 0)), Object.assign({ cval: cv }, tagOf(a, b))); }
      const ga = gen(a), gb = gen(b);
      return GN(T.bool, and ? function* (fr) { if (!(yield* ga(fr))) return 0; return (yield* gb(fr)) ? 1 : 0; } : function* (fr) { if (yield* ga(fr)) return 1; return (yield* gb(fr)) ? 1 : 0; });
    }
    let a = this.R(this.expr(n.l)), b = this.R(this.expr(n.r));
    const vm = this.vm;
    // String operators
    if (isStringT(a.ty) || isStringT(b.ty)) {
      const spec = (isStringT(a.ty) ? a.ty : b.ty).canon.spec;
      const ta = a.ty, tb = b.ty;
      if (!['+', '==', '!=', '<', '>', '<=', '>='].includes(op)) this.err(`no match for 'operator${op}' (operand types are '${typeStr(ta)}' and '${typeStr(tb)}')`, at);
      if (!isStringT(a.ty) && op !== '+') { /* const char* == String */ }
      const sa = v => spec.text(vm, v, ta), sb = v => spec.text(vm, v, tb);
      if (op === '+') {
        if (!isStringT(a.ty) && isPtrT(a.ty) && !isStringT(b.ty)) this.err(`invalid operands`, at);
        return map2(a, b, this.sys.StringT, (x, y) => sa(x) + sb(y));
      }
      const cmp = { '==': (x, y) => x === y, '!=': (x, y) => x !== y, '<': (x, y) => x < y, '>': (x, y) => x > y, '<=': (x, y) => x <= y, '>=': (x, y) => x >= y }[op];
      return map2(a, b, T.bool, (x, y) => (cmp(sa(x), sb(y)) ? 1 : 0));
    }
    if (isClassT(a.ty) || isClassT(b.ty)) this.err(`no match for 'operator${op}' (operand types are '${typeStr(a.ty)}' and '${typeStr(b.ty)}')`, at);
    if (isStructT(a.ty) || isStructT(b.ty)) this.err(`no match for 'operator${op}' (operand types are '${typeStr(a.ty)}' and '${typeStr(b.ty)}')`, at);
    const pa = isPtrT(a.ty), pb = isPtrT(b.ty);
    if (pa || pb || isNullT(a.ty) || isNullT(b.ty)) {
      if ((op === '+' || op === '-') && pa && isInt(b.ty)) {
        const sz = Math.max(1, a.ty.canon.to.size), sign = op === '+' ? 1 : -1;
        const bi = this.conv(b, T.int, at);
        return map2(a, bi, a.ty, (p, i) => (p + sign * i * sz) >>> 0);
      }
      if (op === '+' && pb && isInt(a.ty)) { const sz = Math.max(1, b.ty.canon.to.size); const ai = this.conv(a, T.int, at); return map2(ai, b, b.ty, (i, p) => (p + i * sz) >>> 0); }
      if (op === '-' && pa && pb) { const sz = Math.max(1, a.ty.canon.to.size); return map2(a, b, T.int, (p, q) => Math.trunc((p - q) / sz) | 0); }
      if (['==', '!=', '<', '>', '<=', '>='].includes(op)) {
        if (!(pa || this.isNull(a)) || !(pb || this.isNull(b))) {
          if (!((pa && this.isNull(b)) || (pb && this.isNull(a)))) this.err(`ISO C++ forbids comparison between pointer and integer [-fpermissive]`, at);
        }
        return this.compare(op, map1(a, T.uint, v => Number(v) >>> 0), map1(b, T.uint, v => Number(v) >>> 0));
      }
      this.err(`invalid operands of types '${typeStr(a.ty)}' and '${typeStr(b.ty)}' to binary 'operator${op}'`, at);
    }
    if (!isArith(a.ty) || !isArith(b.ty)) this.err(`invalid operands of types '${typeStr(a.ty)}' and '${typeStr(b.ty)}' to binary 'operator${op}'`, at);
    if (op === '<<' || op === '>>') {
      const lt = promote(a.ty);
      if (lt.k === 'float' || promote(b.ty).k === 'float') this.err(`invalid operands of types '${typeStr(a.ty)}' and '${typeStr(b.ty)}' to binary 'operator${op}'`, at);
      const la = this.conv(a, lt, at), rb = this.conv(b, promote(b.ty), at);
      if (rb.cval !== undefined && Number(rb.cval) >= lt.size * 8) this.warn(`${op === '<<' ? 'left' : 'right'} shift count >= width of type [-Wshift-count-overflow]`, at);
      const fn = this.arith(op, lt, at);
      const cv = (la.cval !== undefined && rb.cval !== undefined) ? safeConst(() => fn(la.cval, rb.cval)) : undefined;
      return map2(la, rb, lt, fn, { cval: cv });
    }
    const ct = usual(a.ty, b.ty);
    if (['==', '!=', '<', '>', '<=', '>='].includes(op)) {
      const ai = intInfo(a.ty), bi = intInfo(b.ty);
      if (ai.k === 'int' && bi.k === 'int' && ct.k === 'int' && !ct.signed && ((ai.signed && a.cval === undefined) || (bi.signed && b.cval === undefined)) && ['<', '>', '<=', '>='].includes(op)) {
        this.warn(`comparison of integer expressions of different signedness: '${typeStr(a.ty)}' and '${typeStr(b.ty)}' [-Wsign-compare]`, at);
      }
      return this.compare(op, this.conv(a, ct, at), this.conv(b, ct, at));
    }
    const ca = this.conv(a, ct, at), cb = this.conv(b, ct, at);
    const fn = this.arith(op, ct, at);
    if ((op === '/' || op === '%') && cb.cval !== undefined && Number(cb.cval) === 0 && ct.k !== 'float') this.warn('division by zero [-Wdiv-by-zero]', at);
    const cv = (ca.cval !== undefined && cb.cval !== undefined) ? safeConst(() => fn(ca.cval, cb.cval)) : undefined;
    return map2(ca, cb, ct, fn, { cval: cv, isLit: a.isLit && b.isLit });
  }
  compare(op, a, b) {
    const f = { '==': (x, y) => (x == y ? 1 : 0), '!=': (x, y) => (x != y ? 1 : 0), '<': (x, y) => (x < y ? 1 : 0), '>': (x, y) => (x > y ? 1 : 0), '<=': (x, y) => (x <= y ? 1 : 0), '>=': (x, y) => (x >= y ? 1 : 0) }[op];
    const cv = (a.cval !== undefined && b.cval !== undefined) ? f(a.cval, b.cval) : undefined;
    return map2(a, b, T.bool, f, { cval: cv });
  }
  assign(n) {
    const at = n.at;
    const l = this.expr(n.l);
    if (!l.lv) this.err(`lvalue required as left operand of assignment`, at);
    this.checkWritable(l, at);
    const t = l.ty;
    const st = this.store(t);
    if (n.op === '=') {
      if (n.r.k === 'init') {
        const init = this.initializer(t, n.r, at);
        return map1(l, t, (a, fr) => { init(a, fr); return a; }, { lv: false, initGen: init.isGen });
      }
      const r = this.conv(this.expr(n.r), unqual(t), at, false, 'in assignment');
      if (isClassT(t) || isStructT(t)) return map2(l, r, t, (a, v) => { st(a, v); return v; });
      return map2(l, r, unqual(t), (a, v) => { st(a, v); return v; });
    }
    const bop = n.op.slice(0, -1);
    const ld = this.load(t);
    if (isStringT(t) && bop === '+') {
      const r = this.R(this.expr(n.r));
      const spec = t.canon.spec, vm = this.vm, rt = r.ty;
      if (!(isStringT(rt) || isPtrT(rt) || isArrT(rt) || isInt(rt) || isFloatT(rt))) this.err(`no match for 'operator+=' (operand types are 'String' and '${typeStr(rt)}')`, at);
      return map2(l, r, t, (a, v) => { const s = ld(a) + spec.appendText(vm, v, rt); st(a, s); return s; });
    }
    const r = this.R(this.expr(n.r));
    if (isPtrT(t) && (bop === '+' || bop === '-')) {
      if (!isInt(r.ty)) this.err(`invalid conversion from '${typeStr(r.ty)}' to '${typeStr(t)}'`, at);
      const sz = Math.max(1, t.canon.to.size), sign = bop === '+' ? 1 : -1;
      const ri = this.conv(r, T.int, at);
      return map2(l, ri, t, (a, i) => { const v = (ld(a) + sign * i * sz) >>> 0; st(a, v); return v; });
    }
    if (!isArith(t) || !isArith(r.ty)) this.err(`invalid operands of types '${typeStr(t)}' and '${typeStr(r.ty)}' to binary 'operator${bop}'`, at);
    const ct = (bop === '<<' || bop === '>>') ? promote(t) : usual(t, r.ty);
    const fn = this.arith(bop, ct, at);
    const toCt = this.convFn(t, ct), back = this.convFn(ct, t);
    const rc = this.conv(r, (bop === '<<' || bop === '>>') ? promote(r.ty) : ct, at);
    return map2(l, rc, unqual(t), (a, v) => { const res = back(fn(toCt(ld(a)), v)); st(a, res); return res; });
  }
  convFn(from, to) {
    const F = from.canon, Tt = to.canon;
    const fk = F.k === 'enum' ? 'int' : F.k, tk = Tt.k === 'enum' ? 'int' : Tt.k;
    if (tk === 'int') {
      if (intInfo(to).isBool) return v => ((typeof v === 'bigint' ? v !== 0n : v !== 0) ? 1 : 0);
      const W = wrapper(to);
      if (fk === 'float') return v => W(Number.isFinite(v) ? Math.trunc(v) : 0);
      return W;
    }
    if (tk === 'float') { const fr = Tt.size === 4 ? Math.fround : (x => x); return v => fr(Number(v)); }
    return v => v;
  }
  ternary(n) {
    const c = this.cond(this.expr(n.c), n.at);
    let a = this.R(this.expr(n.a)), b = this.R(this.expr(n.b));
    let ty;
    if (isArith(a.ty) && isArith(b.ty)) { ty = usual(a.ty, b.ty); a = this.conv(a, ty, n.at); b = this.conv(b, ty, n.at); }
    else if (isPtrT(a.ty) && (isPtrT(b.ty) || this.isNull(b))) { ty = a.ty; b = this.conv(b, ty, n.at); }
    else if (isPtrT(b.ty) && this.isNull(a)) { ty = b.ty; a = this.conv(a, ty, n.at); }
    else if (isStringT(a.ty) || isStringT(b.ty)) { ty = this.sys.StringT; a = this.conv(a, ty, n.at); b = this.conv(b, ty, n.at); }
    else if (sameType(a.ty, b.ty)) ty = a.ty;
    else if (isVoidT(a.ty) && isVoidT(b.ty)) ty = T.void;
    else this.err(`operands to '?:' have different types '${typeStr(a.ty)}' and '${typeStr(b.ty)}'`, n.at);
    if (c.sync && a.sync && b.sync) {
      const fc = c.f, fa = a.f, fb = b.f;
      const cv = c.cval !== undefined && a.cval !== undefined && b.cval !== undefined ? (c.cval ? a.cval : b.cval) : undefined;
      return S(ty, fr => (fc(fr) ? fa(fr) : fb(fr)), { cval: cv });
    }
    const gc = gen(c), ga = gen(a), gb = gen(b);
    return GN(ty, function* (fr) { return (yield* gc(fr)) ? yield* ga(fr) : yield* gb(fr); });
  }
  index(n) {
    const base = this.expr(n.a);
    if (isStringT(base.ty)) {
      const spec = base.ty.canon.spec, vm = this.vm;
      const i = this.conv(this.expr(n.i), T.int, n.at);
      return map2(this.R(base), i, T.char, (s, k) => spec.charAt(vm, s, k));
    }
    const a = this.R(base);
    const i = this.R(this.expr(n.i));
    if (!isPtrT(a.ty)) this.err(`invalid types '${typeStr(a.ty)}[${typeStr(i.ty)}]' for array subscript`, n.at);
    if (!isInt(i.ty)) this.err(`invalid types '${typeStr(a.ty)}[${typeStr(i.ty)}]' for array subscript`, n.at);
    const et = a.ty.canon.to;
    const sz = Math.max(1, et.size);
    const arrN = a.decayedFrom ? a.decayedFrom.canon.n : null;
    const vm = this.vm;
    const ic = this.conv(i, T.int, n.at);
    if (arrN != null && ic.cval !== undefined && (Number(ic.cval) >= arrN || Number(ic.cval) < 0)) this.warn(`array subscript ${ic.cval} is outside array bounds of '${typeStr(a.decayedFrom)}' [-Warray-bounds]`, n.at);
    const where = n.at;
    return Object.assign(map2(a, ic, et, (p, k) => {
      if (arrN != null && (k < 0 || k >= arrN)) vm.boundsWarn(where, k, arrN);
      if (p === 0) throw new SP.Fault('LoadProhibited', 'null pointer dereference (indexing a null pointer)', { addr: 0 });
      return (p + k * sz) >>> 0;
    }), { lv: true });
  }
  member(n) {
    let base = this.expr(n.e);
    let st;
    if (n.arrow) {
      base = this.R(base);
      if (!isPtrT(base.ty)) this.err(`base operand of '->' has non-pointer type '${typeStr(base.ty)}'`, n.at);
      st = base.ty.canon.to;
      base = Object.assign(map1(base, st, a => this.checkPtr(a)), { lv: true, viaPtr: true });
    } else {
      if (isPtrT(this.R(base).ty) && (isStructT(this.R(base).ty.canon.to) || isClassT(this.R(base).ty.canon.to))) this.err(`request for member '${n.name}' in '${this.describe(n.e)}', which is of pointer type '${typeStr(this.R(base).ty)}' (maybe you meant to use '->' ?)`, n.at);
      st = base.ty;
      if (!base.lv && !isClassT(st)) { if (isStructT(st)) base = Object.assign({}, base, { lv: true }); }
    }
    const c = st.canon;
    if (c.k === 'class') return Object.assign({}, base, { method: n.name, cls: c, memberAt: n.at, objTy: st });
    if (c.k !== 'struct') this.err(`request for member '${n.name}' in '${this.describe(n.e)}', which is of non-class type '${typeStr(st)}'`, n.at);
    if (!c.complete) this.err(`invalid use of incomplete type '${typeStr(st)}'`, n.at);
    const f = c.fields.find(x => x.name === n.name) || (c.aliases && c.aliases[n.name] && c.fields.find(x => x.name === c.aliases[n.name]));
    if (!f) this.err(`'${typeStr(unqual(st))}' has no member named '${n.name}'`, n.at);
    const off = f.offset;
    const ft = st.isConst && !f.type.isConst ? qual(f.type, true, false) : f.type;
    return Object.assign(map1(base, ft, a => a + off), { lv: true, memberOf: c, fieldName: f.name, globalName: base.globalName ? base.globalName + '.' + f.name : undefined });
  }
  describe(e) {
    if (e.k === 'id') return e.name;
    if (e.k === 'mem') return this.describe(e.e) + (e.arrow ? '->' : '.') + e.name;
    return 'expression';
  }
  cast(n) {
    const c = this.expr(n.e);
    const to = n.ty;
    if (isVoidT(to)) return map1(this.R(c), T.void, () => undefined);
    if (isStructT(to) || isArrT(to)) this.err(`invalid cast to '${typeStr(to)}'`, n.at);
    if (c.funcSet && isPtrT(to)) { const f = c.funcSet[0]; return S(to, () => f.id, { funcRef: f }); }
    return this.conv(c, to, n.at, true);
  }
  construct(n) {
    const t = n.ty;
    if (isClassT(t)) {
      const spec = t.canon.spec, vm = this.vm;
      if (!spec.construct) this.err(`no matching function for call to '${t.canon.name}()'`, n.at);
      const args = n.args.map(a => this.R(this.expr(a)));
      const tys = args.map(a => a.ty);
      spec.checkCtor && spec.checkCtor(tys, (m) => this.err(m, n.at));
      return this.callN(args, t, vals => spec.construct(vm, vals, tys));
    }
    if (n.args.length !== 1) this.err(`expected one argument for functional cast to '${typeStr(t)}'`, n.at);
    return this.conv(this.expr(n.args[0]), t, n.at, true);
  }
  callN(args, ty, op, extra) {
    if (args.every(a => a.sync)) { const fs = args.map(a => a.f); return S(ty, fr => op(fs.map(f => f(fr)), fr), extra); }
    const gs = args.map(gen);
    return GN(ty, function* (fr) { const v = []; for (const g of gs) v.push(yield* g(fr)); return op(v, fr); }, extra);
  }

  /* ---------- calls ---------- */
  call(n) {
    const callee = this.expr(n.f);
    const at = n.at;
    if (callee.funcSet) return this.callUser(callee.funcSet, n.args, at, callee.fnName);
    if (callee.builtin) return this.callBuiltin(callee.builtin, n.args, at);
    if (callee.method) return this.callMethod(callee, n.args, at);
    if (fnPtrTarget(callee.ty) || isFuncT(callee.ty)) this.err('calling through function pointer variables is not supported by this simulator', at);
    this.err(`'${this.describe(n.f)}' cannot be used as a function`, at);
  }
  pickOverload(list, args, at, name) {
    const nargs = args.length;
    const fits = list.filter(f => nargs <= f.params.length && nargs >= f.params.filter(p => !p.def).length);
    if (!fits.length) {
      if (list.length === 1) {
        const f = list[0];
        this.err(`${nargs > f.params.length ? 'too many' : 'too few'} arguments to function '${typeStr(f.type.ret)} ${name}(${f.params.map(p => typeStr(p.type) + (p.ref ? '&' : '')).join(', ')})'`, at);
      }
      this.err(`no matching function for call to '${name}(${args.map(a => typeStr(this.R(a).ty)).join(', ')})'`, at);
    }
    if (fits.length === 1) return fits[0];
    let best = null, bestScore = -1;
    for (const f of fits) {
      let score = 0, ok = true;
      args.forEach((a, i) => {
        const p = f.params[i];
        const r = this.R(a);
        if (sameType(r.ty, p.type)) score += 3;
        else if (this.canConvert(r, p.type)) score += 1;
        else ok = false;
      });
      if (ok && score > bestScore) { best = f; bestScore = score; }
    }
    if (!best) this.err(`no matching function for call to '${name}(${args.map(a => typeStr(this.R(a).ty)).join(', ')})'`, at);
    return best;
  }
  argFor(p, aNode, at, fname, idx) {
    if (p.ref) {
      const a = this.expr(aNode);
      if (a.lv && !isArrT(a.ty)) {
        if (!p.type.isConst && a.ty.isConst) this.err(`binding reference of type '${typeStr(p.type)}&' to '${typeStr(a.ty)}' discards qualifiers`, at);
        if (!sameType(unqual(a.ty), unqual(p.type)) && !(isClassT(p.type) && a.ty.canon === p.type.canon)) {
          if (!p.type.isConst) this.err(`cannot bind non-const lvalue reference of type '${typeStr(p.type)}&' to a value of type '${typeStr(a.ty)}'`, at);
        } else return Object.assign({}, a, { lv: false, isAddr: true });
      }
      if (!p.type.isConst) this.err(`cannot bind non-const lvalue reference of type '${typeStr(p.type)}&' to an rvalue of type '${typeStr(this.R(a).ty)}'`, at);
      const c = this.conv(a, unqual(p.type), at, false, `for argument ${idx + 1} of '${fname}'`);
      const vm = this.vm, st = this.store(p.type), size = p.type.canon.size;
      return map1(c, ptrT(p.type), v => { const tmp = vm.tempAlloc(size); st(tmp, v); return tmp; }, { isAddr: true });
    }
    return this.conv(this.expr(aNode), unqual(p.type), at, false, `for argument ${idx + 1} to '${fname}'`);
  }
  callUser(list, argNodes, at, name) {
    const f = this.pickOverload(list, argNodes.map(a => this.expr(a)), at, name);
    const args = f.params.map((p, i) => {
      if (i < argNodes.length) return this.argFor(p, argNodes[i], at, name, i);
      const saveFn = this.fn; this.fn = null;
      const d = this.conv(this.expr(p.def), unqual(p.type), at);
      this.fn = saveFn;
      return d;
    });
    const vm = this.vm;
    const gs = args.map(gen);
    const ty = f.type.canon.ret;
    return GN(ty, function* (fr) {
      const vals = [];
      for (const g of gs) vals.push(yield* g(fr));
      return yield* vm.callUser(f, vals);
    }, { callsUser: true });
  }
  callBuiltin(b, argNodes, at) {
    const vm = this.vm, name = b.name;
    if (b.check) b.check(argNodes.length, m => this.err(m, at));
    let args;
    const ft = b.type && b.type.canon;
    if (b.generic) {
      args = argNodes.map(a => this.R(this.expr(a)));
      if (args.length !== b.generic) this.err(`${args.length > b.generic ? 'too many' : 'too few'} arguments to function '${name}'`, at);
      const ty = args.reduce((acc, a) => (acc ? usual(acc, a.ty) : promote(a.ty)), null);
      args = args.map(a => this.conv(a, ty, at));
      const impl = b.impl;
      return this.callN(args, ty, vals => impl(vm, vals, ty));
    }
    if (ft && ft.k === 'func') {
      const np = ft.params.length;
      if (argNodes.length < np || (argNodes.length > np && !ft.variadic)) this.err(`${argNodes.length > np ? 'too many' : 'too few'} arguments to function '${typeStr(ft.ret)} ${name}(${ft.params.map(typeStr).join(', ')}${ft.variadic ? ', ...' : ''})'`, at);
      args = argNodes.map((a, i) => {
        if (i < np) {
          const pt = ft.params[i];
          const fp = fnPtrTarget(pt);
          if (fp) {
            const c = this.expr(a);
            const fr = c.funcSet ? c.funcSet[0] : (c.funcRef || null);
            if (!fr) this.err(`invalid conversion to '${pt.name || typeStr(pt)}': pass the name of a function`, at);
            if (!sameType(fr.type, fp)) {
              this.err(`invalid conversion from '${typeStr(fr.type)}' to '${pt.name || typeStr(pt)}' {aka '${typeStr(pt.canon)}'} [-fpermissive]` + (b.cbHint ? ` — ${b.cbHint}` : ''), argNodes[i].at);
            }
            return S(pt, () => fr.id, { funcRef: fr });
          }
          return this.conv(this.expr(a), unqual(pt), a.at || at, false, `for argument ${i + 1} to '${name}'`);
        }
        const c = this.R(this.expr(a));
        if (isClassT(c.ty)) this.err(`cannot pass objects of non-trivially-copyable type '${typeStr(c.ty)}' through '...'${isStringT(c.ty) ? " (use .c_str())" : ''}`, a.at || at);
        if (isFloatT(c.ty)) return this.conv(c, T.double, at);
        if (isInt(c.ty) && c.ty.canon.size < 4 && !isEnumT(c.ty)) return this.conv(c, T.int, at);
        return c;
      });
    } else {
      args = argNodes.map(a => this.R(this.expr(a)));
    }
    const tys = args.map(a => a.ty);
    const ret = ft && ft.k === 'func' ? ft.ret : (b.ret || T.void);
    const impl = b.impl;
    if (!impl) this.err(`'${name}' is declared but not implemented in this simulator`, at);
    const ctx = { at, name, tys };
    if (b.gen) {
      const gs = args.map(gen);
      return GN(ret, function* (fr) { const vals = []; for (const g of gs) vals.push(yield* g(fr)); vm.line = at; return yield* impl(vm, vals, ctx); });
    }
    return this.callN(args, ret, vals => impl(vm, vals, ctx));
  }
  callMethod(callee, argNodes, at) {
    const cls = callee.cls, spec = cls.spec, vm = this.vm;
    const m = spec.methods && spec.methods[callee.method];
    if (!m) this.err(`'${typeStr(callee.objTy)}' has no member named '${callee.method}'`, callee.memberAt);
    if (m.check) m.check(argNodes.length, msg => this.err(msg, at));
    if (m.arity !== undefined) {
      const [lo, hi] = Array.isArray(m.arity) ? m.arity : [m.arity, m.arity];
      if (argNodes.length < lo || argNodes.length > hi) this.err(`no matching function for call to '${cls.name}::${callee.method}(${argNodes.length} argument${argNodes.length === 1 ? '' : 's'})'`, at);
    }
    const args = argNodes.map((a, i) => {
      if (m.out && m.out.includes(i)) return this.R(this.expr(a));
      const c = this.R(this.expr(a));
      if (m.noClassArgs && isClassT(c.ty)) this.err(`cannot pass objects of non-trivially-copyable type '${typeStr(c.ty)}' through '...'${isStringT(c.ty) ? ' (use .c_str())' : ''}`, a.at || at);
      return c;
    });
    const tys = args.map(a => a.ty);
    if (m.typeCheck) m.typeCheck(tys, args, msg => this.err(msg, at));
    const objIsLv = callee.lv;
    const objC = objIsLv ? callee : callee;
    const ret = typeof m.ret === 'function' ? m.ret(tys) : (m.ret || T.void);
    const impl = m.impl;
    const ctx = { at, name: callee.method, tys };
    const all = [objC, ...args];
    if (m.gen) {
      const gs = all.map(gen);
      return GN(ret, function* (fr) { const v = []; for (const g of gs) v.push(yield* g(fr)); vm.line = at; return yield* impl(vm, { addr: objIsLv ? v[0] : null, value: objIsLv ? null : v[0], cls }, v.slice(1), ctx); });
    }
    return this.callN(all, ret, v => impl(vm, { addr: objIsLv ? v[0] : null, value: objIsLv ? null : v[0], cls }, v.slice(1), ctx));
  }

  /* ---------- initializers ---------- */
  initializer(t, node, at) {
    const vm = this.vm;
    const c = t.canon;
    if (node.k !== 'init') {
      if (c.k === 'arr' && node.k === 'str' && intInfo(c.of).size === 1) {
        const bytes = [...node.bytes, 0];
        if (c.n != null && bytes.length - 1 > c.n) this.err(`initializer-string for 'char [${c.n}]' is too long [-fpermissive]`, at);
        const n = c.n;
        return Object.assign((a) => { const b = new Uint8Array(n); b.set(bytes.slice(0, n)); vm.mem.setBytes(a, b); }, { isGen: false });
      }
      const e = this.conv(this.expr(node), unqual(t), at, false, 'in initialization');
      const st = this.store(t);
      if (e.sync) { const f = e.f; return Object.assign((a, fr) => st(a, f(fr)), { isGen: false, cval: e.cval }); }
      const g = e.f;
      return Object.assign(function* (a, fr) { st(a, yield* g(fr)); }, { isGen: true });
    }
    if (c.k === 'class') {
      if (node.items.length === 0) { const spec = c.spec; return Object.assign(a => vm.objSet(a, c, spec.defaultValue(vm)), { isGen: false }); }
      if (node.items.length === 1) return this.initializer(t, node.items[0].e, at);
      this.err(`could not convert '{...}' to '${typeStr(t)}'`, at);
    }
    if (c.k === 'arr') {
      const et = c.of;
      if (c.n != null && node.items.length > c.n) this.err(`too many initializers for '${typeStr(t)}'`, at);
      const parts = node.items.map((it, i) => ({ off: i * et.size, f: this.initializer(et, it.e, at) }));
      const total = c.size;
      return this.combineInit(parts, total);
    }
    if (c.k === 'struct') {
      const parts = [];
      let fi = 0;
      for (const it of node.items) {
        let f;
        if (it.desig) { f = c.fields.find(x => x.name === it.desig); if (!f) this.err(`'${typeStr(t)}' has no non-static data member named '${it.desig}'`, at); fi = c.fields.indexOf(f) + 1; }
        else { f = c.fields[fi++]; if (!f) this.err(`too many initializers for '${typeStr(t)}'`, at); }
        parts.push({ off: f.offset, f: this.initializer(f.type, it.e, at) });
      }
      for (const f of c.fields) {
        if (!parts.some(p => p.off === f.offset) && f.init) parts.push({ off: f.offset, f: this.initializer(f.type, f.init, at) });
      }
      return this.combineInit(parts, c.size);
    }
    if (node.items.length === 0) { const st = this.store(t); return Object.assign(a => st(a, 0), { isGen: false }); }
    if (node.items.length > 1) this.err(`scalar object requires one element in initializer`, at);
    return this.initializer(t, node.items[0].e, at);
  }
  combineInit(parts, size) {
    const vm = this.vm;
    if (parts.every(p => !p.f.isGen)) {
      return Object.assign((a, fr) => { vm.mem.fill(a, size, 0); for (const p of parts) p.f(a + p.off, fr); }, { isGen: false });
    }
    return Object.assign(function* (a, fr) {
      vm.mem.fill(a, size, 0);
      for (const p of parts) { if (p.f.isGen) yield* p.f(a + p.off, fr); else p.f(a + p.off, fr); }
    }, { isGen: true });
  }
  defaultInit(t, isGlobal) {
    const c = t.canon, vm = this.vm;
    if (c.k === 'class') { const spec = c.spec; return Object.assign(a => vm.objSet(a, c, spec.defaultValue(vm)), { isGen: false }); }
    if (c.k === 'struct' && c.fields.some(f => f.init || f.type.canon.k === 'class' || (f.type.canon.k === 'struct'))) {
      const parts = [];
      for (const f of c.fields) {
        if (f.init) parts.push({ off: f.offset, f: this.initializer(f.type, f.init, f.tok) });
        else if (f.type.canon.k === 'class' || f.type.canon.k === 'struct') { const d = this.defaultInit(f.type, isGlobal); if (d) parts.push({ off: f.offset, f: d }); }
      }
      if (!parts.length) return null;
      if (isGlobal) return this.combineInit(parts, c.size);
      if (parts.every(p => !p.f.isGen)) return Object.assign((a, fr) => { for (const p of parts) p.f(a + p.off, fr); }, { isGen: false });
      return Object.assign(function* (a, fr) { for (const p of parts) { if (p.f.isGen) yield* p.f(a + p.off, fr); else p.f(a + p.off, fr); } }, { isGen: true });
    }
    return null;
  }

  /* ---------- statements ---------- */
  stmt(s) {
    const vm = this.vm;
    const at = s.at;
    const tick = () => { vm.line = at; vm.debt += vm.stmtCost; return vm.debt >= vm.slice; };
    switch (s.k) {
      case 'empty': return null;
      case 'block': {
        this.pushScope();
        const body = s.body.map(x => this.stmt(x)).filter(Boolean);
        const scope = this.popScope();
        const dtor = scope.objLocals;
        return function* (fr) {
          let sig = 0;
          for (const st of body) { sig = yield* st(fr); if (sig) break; }
          if (dtor.length) for (const a of dtor) vm.destroyLocal(fr.base + a.off, a.cls);
          return sig;
        };
      }
      case 'expr': {
        const e = this.expr(s.e);
        if (e.funcSet && !e.lv) this.warn(`statement is a reference, not call, to function '${e.fnName}' [-Waddress] (did you forget the ()?)`, at);
        if (e.sync) { const f = e.f; return function* (fr) { if (tick()) { const d = vm.debt; vm.debt = 0; yield { t: 'run', us: d }; } f(fr); return 0; }; }
        const g = e.f;
        return function* (fr) { if (tick()) { const d = vm.debt; vm.debt = 0; yield { t: 'run', us: d }; } yield* g(fr); return 0; };
      }
      case 'decl': {
        const parts = s.vars.map(v => this.localVar(v, s)).filter(Boolean);
        return function* (fr) {
          if (tick()) { const d = vm.debt; vm.debt = 0; yield { t: 'run', us: d }; }
          for (const p of parts) { if (p.isGen) yield* p(fr); else p(fr); }
          return 0;
        };
      }
      case 'if': {
        const c = this.cond(this.expr(s.c), at);
        if (s.c.k === 'asg' && s.c.op === '=') this.warn(`suggest parentheses around assignment used as truth value [-Wparentheses] (did you mean '=='?)`, at);
        this.pushScope(); const th = this.stmt(s.t) || (function* () { return 0; }); this.popScopeMerge();
        this.pushScope(); const el = s.f ? this.stmt(s.f) || (function* () { return 0; }) : null; this.popScopeMerge();
        const gc = gen(c), sc = c.sync ? c.f : null;
        return function* (fr) {
          if (tick()) { const d = vm.debt; vm.debt = 0; yield { t: 'run', us: d }; }
          const v = sc ? sc(fr) : yield* gc(fr);
          if (v) return yield* th(fr);
          if (el) return yield* el(fr);
          return 0;
        };
      }
      case 'while': case 'do': case 'for': return this.loop(s);
      case 'rangefor': return this.rangeFor(s);
      case 'switch': return this.switchStmt(s);
      case 'case': case 'default': this.err(`case label not within a switch statement`, at);
      case 'break': if (!this.fn.breakable) this.err(`break statement not within loop or switch`, at); return function* () { return SIG_BREAK; };
      case 'continue': if (!this.fn.loops) this.err(`continue statement not within a loop`, at); return function* () { return SIG_CONT; };
      case 'return': {
        const rt = this.fn.info.type.canon.ret;
        if (!s.e) {
          if (!isVoidT(rt)) this.warn(`return-statement with no value, in function returning '${typeStr(rt)}' [-Wreturn-type]`, at);
          return function* () { return SIG_RET; };
        }
        if (isVoidT(rt)) {
          const e0 = this.expr(s.e);
          if (!isVoidT(e0.ty)) this.err(`return-statement with a value, in function returning 'void' [-fpermissive]`, at);
          const g = gen(e0);
          return function* (fr) { yield* g(fr); return SIG_RET; };
        }
        if (s.e.k === 'init') {
          const init = this.initializer(rt, s.e, at), size = rt.canon.size;
          return function* (fr) { const tmp = vm.tempAlloc(size); if (init.isGen) yield* init(tmp, fr); else init(tmp, fr); fr.ret = tmp; return SIG_RET; };
        }
        const e = this.conv(this.expr(s.e), unqual(rt), at, false, 'in return statement');
        const g = gen(e);
        if (isStructT(rt)) { const size = rt.canon.size; return function* (fr) { const src = yield* g(fr); const tmp = vm.tempAlloc(size); vm.mem.copy(tmp, src, size); fr.ret = tmp; return SIG_RET; }; }
        if (e.sync) { const f = e.f; return function* (fr) { if (tick()) { const d = vm.debt; vm.debt = 0; yield { t: 'run', us: d }; } fr.ret = f(fr); return SIG_RET; }; }
        return function* (fr) { fr.ret = yield* g(fr); return SIG_RET; };
      }
    }
    this.err('unsupported statement', at);
  }
  loop(s) {
    const vm = this.vm, at = s.at;
    this.pushScope();
    const init = s.k === 'for' && s.init ? this.stmt(s.init) : null;
    const c = (s.k === 'for' && !s.c) ? S(T.bool, () => 1, { cval: 1 }) : this.cond(this.expr(s.c), at);
    if (s.c && s.c.k === 'asg' && s.c.op === '=') this.warn(`suggest parentheses around assignment used as truth value [-Wparentheses]`, at);
    const step = s.k === 'for' && s.step ? this.expr(s.step) : null;
    const fnState = this.fn;
    const saveB = fnState.breakable, saveL = fnState.loops;
    fnState.breakable = true; fnState.loops = true;
    this.pushScope();
    const body = this.stmt(s.body) || (function* () { return 0; });
    this.popScopeMerge();
    fnState.breakable = saveB; fnState.loops = saveL;
    const scope = this.popScope();
    const frozen = this.frozenRead(s, c);
    const gc = gen(c), sc = c.sync ? c.f : null;
    const gs = step ? gen(step) : null;
    const isDo = s.k === 'do';
    const dtor = scope.objLocals;
    return function* (fr) {
      if (init) { const r = yield* init(fr); if (r) return r; }
      let frozenVal;
      if (frozen) frozenVal = frozen.read();
      let first = true;
      for (;;) {
        vm.line = at;
        vm.debt += vm.stmtCost;
        if (vm.debt >= vm.slice) { const d = vm.debt; vm.debt = 0; yield { t: 'run', us: d }; }
        if (!(isDo && first)) {
          let v;
          if (frozen) { v = frozen.test(frozenVal, fr); }
          else v = sc ? sc(fr) : yield* gc(fr);
          if (!v) break;
        }
        first = false;
        const sig = yield* body(fr);
        if (sig === SIG_BREAK) break;
        if (sig === SIG_RET) return sig;
        if (gs) yield* gs(fr);
      }
      if (dtor.length) for (const a of dtor) vm.destroyLocal(fr.base + a.off, a.cls);
      return 0;
    };
  }
  /* Emulates GCC keeping a non-volatile variable in a register: a busy-wait loop whose
     body calls nothing and never changes the variable may never see it change. */
  frozenRead(s, c) {
    if (s.k !== 'while' && !(s.k === 'for' && s.c)) return null;
    if (!c.readsGlobalNonVolatile) return null;
    if (hasEffects(s.body) || hasEffects(s.c) || (s.k === 'for' && s.step)) return null;   // any call is a compiler barrier
    const g = c.readsGlobalNonVolatile;
    this.warn(`'${g.name}' is not volatile: in a loop that calls nothing, the compiler may read it once and never again. If an interrupt or callback changes it, declare it 'volatile'.`, s.at);
    const ld = this.load(g.type), a = g.addr, cf = c.sync ? c.f : null;
    if (!cf) return null;
    const vm = this.vm;
    return {
      read: () => ld(a),
      test: (frozenVal, fr) => { const real = ld(a); vm.mem.write(a, g.type.size, frozenVal, isFloatT(g.type)); const v = cf(fr); vm.mem.write(a, g.type.size, real, isFloatT(g.type)); return v; },
    };
  }
  rangeFor(s) {
    const vm = this.vm, at = s.at;
    const range = this.expr(s.range);
    if (!range.lv || !isArrT(range.ty)) this.err(`range-based 'for' needs an array here ('${typeStr(range.ty)}' has no begin/end)`, at);
    const arr = range.ty.canon, n = arr.n, et = arr.of;
    if (!s.v.ref && !this.canConvert(S(et, () => 0), s.v.type)) this.err(`cannot convert '${typeStr(et)}' to '${typeStr(s.v.type)}' in initialization`, at);
    this.pushScope();
    const v = this.declareLocal(s.v.name, s.v.ref ? et : s.v.type, s.v.ref, s.v.tok);
    const fnState = this.fn;
    const saveB = fnState.breakable, saveL = fnState.loops;
    fnState.breakable = true; fnState.loops = true;
    const body = this.stmt(s.body) || (function* () { return 0; });
    fnState.breakable = saveB; fnState.loops = saveL;
    this.popScope();
    const ga = gen(range);
    const ld = this.load(et), cvf = this.convFn(et, s.v.type), st = this.store(s.v.type), sz = et.size, off = v.offset, ref = s.v.ref;
    return function* (fr) {
      const base = yield* ga(fr);
      for (let i = 0; i < n; i++) {
        vm.debt += vm.stmtCost;
        if (vm.debt >= vm.slice) { const d = vm.debt; vm.debt = 0; yield { t: 'run', us: d }; }
        if (ref) vm.mem.write(fr.base + off, 4, base + i * sz); else st(fr.base + off, cvf(ld(base + i * sz)));
        const sig = yield* body(fr);
        if (sig === SIG_BREAK) break;
        if (sig === SIG_RET) return sig;
      }
      return 0;
    };
  }
  switchStmt(s) {
    const vm = this.vm, at = s.at;
    const e = this.R(this.expr(s.e));
    if (!isInt(e.ty)) this.err(`switch quantity not an integer`, at);
    const et = promote(e.ty);
    const ec = this.conv(e, et, at);
    if (s.body.k !== 'block') this.err('switch body must be a { block } in this simulator', at);
    const fnState = this.fn;
    const saveB = fnState.breakable;
    fnState.breakable = true;
    this.pushScope();
    const items = [];
    const labels = new Map();
    let def = -1;
    for (const st of s.body.body) {
      if (st.k === 'case') {
        const v = this.expr(st.e);
        if (v.cval === undefined) this.err(`the value of the case label is not usable in a constant expression`, st.at);
        const key = String(this.convFn(v.ty, et)(v.cval));
        if (labels.has(key)) this.err(`duplicate case value`, st.at);
        labels.set(key, items.length);
        continue;
      }
      if (st.k === 'default') { if (def >= 0) this.err('multiple default labels in one switch', st.at); def = items.length; continue; }
      const c = this.stmt(st);
      if (c) items.push(c);
    }
    this.popScopeMerge();
    fnState.breakable = saveB;
    const ge = gen(ec);
    return function* (fr) {
      vm.line = at;
      const v = String(yield* ge(fr));
      let i = labels.has(v) ? labels.get(v) : def;
      if (i < 0) return 0;
      for (; i < items.length; i++) {
        const sig = yield* items[i](fr);
        if (sig === SIG_BREAK) return 0;
        if (sig) return sig;
      }
      return 0;
    };
  }

  /* ---------- scopes and locals ---------- */
  pushScope() { this.fn.scope = { parent: this.fn.scope, vars: new Map(), objLocals: [] }; }
  popScope() { const s = this.fn.scope; this.fn.scope = s.parent; return s; }
  popScopeMerge() { const s = this.popScope(); if (s.objLocals.length) this.fn.scope.objLocals.push(...s.objLocals); }
  declareLocal(name, type, ref, tok) {
    const fn = this.fn;
    if (fn.scope.vars.has(name)) this.err(`redeclaration of '${typeStr(type)} ${name}'`, tok);
    if (!ref) this.complete(type, tok);
    const size = ref ? 4 : Math.max(1, type.size), align = ref ? 4 : Math.max(1, Math.min(8, type.align || 1));
    fn.cursor = Math.ceil(fn.cursor / align) * align;
    const sym = { k: 'local', name, type, ref: !!ref, offset: fn.cursor, tok };
    fn.cursor += size;
    fn.frameSize = Math.max(fn.frameSize, fn.cursor);
    fn.scope.vars.set(name, sym);
    if (!ref && isClassT(type)) fn.scope.objLocals.push({ off: sym.offset, cls: type.canon });
    return sym;
  }
  localVar(v, decl) {
    const vm = this.vm;
    if (v.storage.static) {
      const g = this.globalVar(v, true);
      return null && g;
    }
    if (v.storage.rtc) this.err(`RTC_DATA_ATTR can only be used on global variables`, v.tok);
    let t = v.type;
    if (isArrT(t) && t.canon.n == null) {
      if (v.init && v.init.k === 'init') t = arrT(t.canon.of, v.init.items.length);
      else if (v.init && v.init.k === 'str') t = arrT(t.canon.of, v.init.bytes.length + 1);
      else this.err(`storage size of '${v.name}' isn't known`, v.tok);
    }
    if (isVoidT(t)) this.err(`variable or field '${v.name}' declared void`, v.tok);
    if (v.ref) {
      if (!v.init) this.err(`'${v.name}' declared as reference but not initialized`, v.tok);
      const target = this.expr(v.init);
      if (!target.lv) this.err(`cannot bind non-const lvalue reference of type '${typeStr(t)}&' to an rvalue`, v.tok);
      const sym = this.declareLocal(v.name, t, true, v.tok);
      const off = sym.offset;
      if (target.sync) { const f = target.f; return fr => vm.mem.write(fr.base + off, 4, f(fr)); }
      const g = target.f;
      return Object.assign(function* (fr) { vm.mem.write(fr.base + off, 4, yield* g(fr)); }, { isGen: true });
    }
    let init = null;
    if (v.ctorArgs) {
      if (!isClassT(t)) {
        if (v.ctorArgs.length !== 1) this.err(`expression list treated as compound expression in initializer [-fpermissive]`, v.tok);
        init = this.initializer(t, v.ctorArgs[0], v.tok);
      } else init = this.ctorInit(t, v.ctorArgs, v.tok);
    } else if (v.init) init = this.initializer(t, v.init, v.tok);
    const sym = this.declareLocal(v.name, t, false, v.tok);
    const off = sym.offset;
    if (!init) {
      const d = this.defaultInit(t, false);
      if (d) { if (d.isGen) return Object.assign(function* (fr) { yield* d(fr.base + off, fr); }, { isGen: true }); return fr => d(fr.base + off, fr); }
      return null;
    }
    if (init.isGen) return Object.assign(function* (fr) { yield* init(fr.base + off, fr); }, { isGen: true });
    return fr => init(fr.base + off, fr);
  }
  ctorInit(t, argNodes, at) {
    const c = t.canon, spec = c.spec, vm = this.vm;
    const args = argNodes.map(a => this.R(this.expr(a)));
    const tys = args.map(a => a.ty);
    if (spec.checkCtor) spec.checkCtor(tys, m => this.err(m, at));
    const e = this.callN(args, t, vals => spec.construct(vm, vals, tys));
    if (e.sync) { const f = e.f; return Object.assign((a, fr) => vm.objSet(a, c, f(fr)), { isGen: false }); }
    const g = e.f;
    return Object.assign(function* (a, fr) { vm.objSet(a, c, yield* g(fr)); }, { isGen: true });
  }

  /* ---------- globals and functions ---------- */
  globalVar(v, isStaticLocal) {
    let t = v.type;
    const name = isStaticLocal ? `${this.fn.info.name}::${v.name}` : v.name;
    if (!isStaticLocal && this.globals.has(v.name)) {
      const g = this.globals.get(v.name);
      if (!(g.extern || v.storage.extern)) this.err(`redefinition of '${typeStr(t)} ${v.name}'`, v.tok);
    }
    if (this.funcs.has(v.name)) this.err(`'${typeStr(t)} ${v.name}' redeclared as different kind of entity`, v.tok);
    const sysSym = this.sys.symbols.get(v.name);
    if (sysSym && !isStaticLocal && sysSym.k !== 'unavailable' && this.headerOk(sysSym.header || 'core')) this.err(`'${v.name}' conflicts with a declaration in the Arduino core or a library — pick another name`, v.tok);
    if (isArrT(t) && t.canon.n == null) {
      if (v.init && v.init.k === 'init') t = arrT(t.canon.of, v.init.items.length);
      else if (v.init && v.init.k === 'str') t = arrT(t.canon.of, v.init.bytes.length + 1);
      else this.err(`storage size of '${v.name}' isn't known`, v.tok);
    }
    if (isVoidT(t)) this.err(`variable or field '${v.name}' declared void`, v.tok);
    if (v.ref) this.err(`global references are not supported by this simulator`, v.tok);
    this.complete(t, v.tok);
    if (v.storage.extern && !v.init) { this.globals.set(name, { k: 'global', name, type: t, addr: 0, index: this.declIndex, extern: true }); return null; }
    const rtc = !!v.storage.rtc;
    if (rtc && isClassT(t)) this.err(`RTC_DATA_ATTR cannot hold '${typeStr(t)}' (only plain data survives deep sleep)`, v.tok);
    const addr = this.allocData(t, rtc, v.tok);
    const sym = { k: 'global', name, type: t, addr, index: isStaticLocal ? -1 : this.declIndex, rtc, always: isStaticLocal };
    let init = null;
    const saveFn = this.fn;
    if (!isStaticLocal) this.fn = null;
    try {
      if (v.ctorArgs) init = isClassT(t) ? this.ctorInit(t, v.ctorArgs, v.tok) : this.initializer(t, v.ctorArgs[0], v.tok);
      else if (v.init) init = this.initializer(t, v.init, v.tok);
      else init = this.defaultInit(t, true);
    } finally { this.fn = saveFn; }
    if (isStaticLocal) this.fn.scope.vars.set(v.name, sym);
    else this.globals.set(name, sym);
    this.inits.push({ sym, init, rtc, at: v.tok });
    return sym;
  }
  declareFunc(d) {
    let list = this.funcs.get(d.name);
    if (!list) { list = []; this.funcs.set(d.name, list); }
    const existing = list.find(f => f.params.length === d.params.length && f.params.every((p, i) => sameType(unqual(p.type), unqual(d.params[i].type)) && !!p.ref === !!d.params[i].ref));
    if (existing) {
      if (!sameType(existing.type.canon.ret, d.type.canon.ret)) this.err(`ambiguating new declaration of '${typeStr(d.type.canon.ret)} ${d.name}(...)'`, d.at);
      if (d.k === 'func') {
        if (existing.decl && existing.decl.k === 'func') this.err(`redefinition of '${typeStr(d.type.canon.ret)} ${d.name}(${d.params.map(p => typeStr(p.type)).join(', ')})'`, d.at);
        existing.decl = d;
        d.params.forEach((p, i) => { if (!p.def && existing.params[i].def) p.def = existing.params[i].def; });
        existing.params = d.params;
      }
      return existing;
    }
    if (this.sys.symbols.has(d.name)) {
      const s = this.sys.symbols.get(d.name);
      if (s.k === 'bfunc' && s.userDefines) { /* allowed: user provides setup/loop-like hooks */ }
      else if (s.k !== 'unavailable' && this.headerOk(s.header || 'core')) this.err(`'${d.name}' is already defined by the Arduino core or a library: pick another name for your function` + (s.k === 'macroLike' ? ` (Arduino defines ${d.name} as a macro)` : ''), d.at);
    }
    const info = { name: d.name, type: d.type, params: d.params, decl: d, id: 0, frameSize: 0, body: null, attrs: d.attrs || {} };
    info.id = this.vm.registerFunc(info);
    list.push(info);
    this.funcList.push(info);
    return info;
  }
  compileFunc(info, index) {
    const d = info.decl;
    const fn = { info, index, scope: null, cursor: 0, frameSize: 0, breakable: false, loops: false };
    this.fn = fn;
    this.pushScope();
    info.paramSlots = d.params.map(p => {
      if (!p.name) return { anon: true, ref: p.ref, type: p.type, offset: 0, store: () => {} };
      const sym = this.declareLocal(p.name, p.type, p.ref, p.tok);
      return { ref: !!p.ref, type: p.type, offset: sym.offset, store: p.ref ? null : this.store(p.type), cls: isClassT(p.type) ? p.type.canon : null };
    });
    const body = this.stmt(d.body) || (function* () { return 0; });
    const top = this.popScope();
    info.objParams = top.objLocals;
    info.frameSize = Math.ceil(fn.frameSize / 16) * 16 + 16;
    info.body = body;
    info.hasReturnValue = !isVoidT(info.type.canon.ret);
    if (info.hasReturnValue && !this.alwaysReturns(d.body)) this.warn(`control reaches end of non-void function [-Wreturn-type]`, d.body.at && { file: d.at.file, line: lastLine(d.body), col: 1 });
    this.fn = null;
  }
  alwaysReturns(s) {
    if (!s) return false;
    switch (s.k) {
      case 'return': return true;
      case 'block': return s.body.some(x => this.alwaysReturns(x));
      case 'if': return !!s.f && this.alwaysReturns(s.t) && this.alwaysReturns(s.f);
      case 'while': case 'for': return (s.k === 'for' && !s.c) || (s.c && s.c.k === 'bool' && s.c.v) || (s.c && s.c.k === 'num' && Number(s.c.v) !== 0);
      case 'expr': return s.e.k === 'call' && s.e.f.k === 'id' && this.sys.noReturn.has(s.e.f.name);
      case 'switch': {
        if (!s.body || s.body.k !== 'block') return false;
        const b = s.body.body;
        const hasDefault = b.some(x => x.k === 'default');
        const breaks = b.some(x => x.k === 'break');
        return hasDefault && !breaks && b.length > 0 && this.alwaysReturns(b[b.length - 1]);
      }
    }
    return false;
  }
  compile(ast) {
    // pass 1: declare all functions (Arduino generates prototypes for you) — with the IDE's
    // two exceptions, both checked in CI against esp32 core 3.3.8
    let pos = 0;
    const protoSeen = new Set();
    for (const d of ast) {
      pos++;
      if (d.k === 'proto') protoSeen.add(d.name);
      if (d.k !== 'func' && d.k !== 'proto') continue;
      const inIno = d.at && /\.ino$/.test(d.at.file || '');
      if (d.k === 'func' && inIno && d.attrs && d.attrs['cxx:noreturn'] && !protoSeen.has(d.name))
        this.err(`function '${typeStr(d.type.canon.ret)} ${d.name}(${d.params.map(p => typeStr(p.type)).join(', ')})' declared '[[noreturn]]' but its first declaration was not — the Arduino IDE adds a prototype for it at the top of the sketch, without the attribute. Leave [[noreturn]] out and say it in a comment.`, d.at);
      const info = this.declareFunc(d);
      if (d.k === 'func' && inIno && !protoSeen.has(d.name) && d.params.some(p => p.def)) info.hiddenUntil = info.hiddenUntil ? Math.min(info.hiddenUntil, pos) : pos;
    }
    // pass 2: globals in order, then function bodies
    let idx = 0;
    const funcsAt = [];
    for (const d of ast) {
      idx++;
      this.declIndex = idx;
      if (d.k === 'gvars') for (const v of d.vars) this.globalVar(v, false);
      if (d.k === 'func') funcsAt.push([d, idx]);
    }
    for (const [d, i] of funcsAt) {
      const info = this.funcs.get(d.name).find(f => f.decl === d);
      this.compileFunc(info, i);
    }
    for (const list of this.funcs.values()) for (const f of list) {
      if (!f.decl || f.decl.k !== 'func') this.err(`undefined reference to '${f.name}'`, f.decl.at);
    }
    const setup = this.funcs.get('setup'), loop = this.funcs.get('loop');
    if (!setup) throw new CompileError(`undefined reference to 'setup()' (every sketch needs void setup())`, null, 'link');
    if (!loop) throw new CompileError(`undefined reference to 'loop()' (every sketch needs void loop(), even if it is empty)`, null, 'link');
    const s0 = setup.find(f => f.params.length === 0), l0 = loop.find(f => f.params.length === 0);
    if (!s0 || !isVoidT(s0.type.canon.ret)) throw new CompileError(`setup must be declared as 'void setup()'`, setup[0].decl.at);
    if (!l0 || !isVoidT(l0.type.canon.ret)) throw new CompileError(`loop must be declared as 'void loop()'`, loop[0].decl.at);
    return {
      setup: s0, loop: l0, inits: this.inits, rodata: this.rodata, warnings: this.warnings, funcs: this.funcList,
      dataEnd: this.dataCur, rtcEnd: this.rtcCur, globals: this.globals, headers: this.headers,
    };
  }
}
function hasEffects(n) {
  if (!n || typeof n !== 'object') return false;
  if (Array.isArray(n)) return n.some(hasEffects);
  if (n.k === 'call' || n.k === 'asg' || n.k === 'ctor') return true;
  if (n.k === 'un' && /\+\+|--/.test(n.op)) return true;
  for (const key of ['e', 'l', 'r', 'c', 'a', 'b', 'f', 't', 'i', 'body', 'init', 'step', 'args', 'items', 'vars', 'range']) if (n[key] && hasEffects(n[key])) return true;
  return false;
}
function lastLine(b) { let l = b.at ? b.at.line : 1; (function walk(n) { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { n.forEach(walk); return; } if (n.at && n.at.line > l) l = n.at.line; for (const k of ['e', 'l', 'r', 'c', 'a', 'b', 'f', 't', 'i', 'body', 'init', 'step', 'args', 'items', 'vars']) if (n[k] && typeof n[k] === 'object') walk(n[k]); })(b); return l + 1; }
function safeConst(f) { try { return f(); } catch (e) { return undefined; } }

SP.Compiler = Compiler;
SP.SIG = { BREAK: SIG_BREAK, CONT: SIG_CONT, RET: SIG_RET };
SP.typeHelpers = { promote, usual, intInfo, isStringT, isClassT, isPtrT, isArrT, isStructT, isFloatT, isVoidT };
})(typeof globalThis !== 'undefined' ? globalThis : this);
