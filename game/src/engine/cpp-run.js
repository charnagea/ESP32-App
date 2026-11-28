/* Night Shift — program runtime: memory layout, call frames, globals, boot.
   One VM per simulated board. The board (sim/board.js) drives the generator that runVM returns. */
(function (G) {
'use strict';
const SP = G.SP;
const { T, CompileError, Fault, Memory, Heap } = SP;

/* ---------------- system environment from the board's virtual headers ---------------- */
function buildSystem(hal) {
  const env = SP.makeEnv();
  env.system = true;
  const symbols = new Map();
  const typeGroup = new Map();
  const groupOf = new Map();
  const groups = hal.groups;
  const sizeT = SP.alias('size_t', T.uint);
  env.typeNames.set('size_t', sizeT);
  typeGroup.set('size_t', 'core');
  for (const [cname, spec] of Object.entries(hal.classes)) {
    const ct = SP.classT(cname, spec);
    spec.type = ct;
    env.typeNames.set(cname, ct);
    typeGroup.set(cname, spec.header || 'core');
  }
  for (const g of groups) {
    const before = new Set(env.typeNames.keys());
    const beforeEnum = new Set(env.enumConsts.keys());
    for (const [name, sig] of Object.entries(g.fnptr || {})) {
      const ret = SP.parseTypeString(sig[0], env);
      const params = sig[1].map(s => SP.parseTypeString(s, env));
      const ft = SP.funcT(ret, params, false);
      env.typeNames.set(name, SP.alias(name, SP.ptrT(ft)));
    }
    const pp = SP.preprocess({ [g.name]: g.decls }, g.name, {});
    const decls = SP.parseTokens(pp.tokens, env);
    for (const d of decls) {
      if (d.k === 'proto') {
        const impl = hal.impl[d.name];
        symbols.set(d.name, Object.assign({ k: 'bfunc', name: d.name, type: d.type, header: g.name }, impl || {}, impl ? { impl: impl.fn, gen: !!impl.gen } : {}));
      }
    }
    for (const n of env.typeNames.keys()) if (!before.has(n)) typeGroup.set(n, g.name);
    for (const n of env.enumConsts.keys()) if (!beforeEnum.has(n)) { const c = env.enumConsts.get(n); symbols.set(n, { k: 'const', type: c.type, value: c.value, header: g.name }); }
    groupOf.set(g.name, g);
  }
  for (const [name, c] of Object.entries(hal.consts || {})) symbols.set(name, Object.assign({ k: 'const' }, c, { type: typeof c.type === 'string' ? SP.parseTypeString(c.type, env) : (c.type || T.int) }));
  for (const [name, b] of Object.entries(hal.generic || {})) symbols.set(name, Object.assign({ k: 'bfunc', name }, b, { impl: b.fn }));
  for (const [name, m] of Object.entries(hal.unavailable || {})) symbols.set(name, { k: 'unavailable', msg: m });
  for (const [name, o] of Object.entries(hal.objects || {})) {
    const spec = hal.classes[o.cls];
    symbols.set(name, { k: 'object', name, type: spec.type, header: o.header || spec.header || 'core', objName: name, boards: o.boards });
  }
  return { env, symbols, typeGroup, sizeT, StringT: hal.classes.String.type, noReturn: new Set(hal.noReturn || []), hints: hal.hints || {}, headerFiles: hal.headerFiles, groups: groupOf };
}
SP.buildSystem = buildSystem;

SP.parseTypeString = function (str, env) {
  const pp = SP.preprocess({ t: str }, 't', {});
  const p = new SP.Parser(pp.tokens, env);
  const t = p.typeId();
  if (!t) throw new Error('bad type string ' + str);
  return t;
};

/* ---------------- compile a sketch for one board ---------------- */
function compileSketch(files, main, board, hal, sys) {
  const errors = [];
  const vm = new VM(board);
  const known = {};
  for (const h of Object.keys(hal.headerFiles)) known[h] = 1;
  let pp;
  try {
    pp = SP.preprocess(files, main, { knownHeaders: known, defines: Object.assign({}, hal.defines, board.defines || {}), warnRedefine: true });
  } catch (e) { if (e instanceof CompileError) return { ok: false, errors: [e], warnings: [] }; throw e; }
  const headers = new Set(['core']);
  for (const h of pp.headers) { const g = hal.headerFiles[h]; if (Array.isArray(g)) g.forEach(x => headers.add(x)); else if (g) headers.add(g); }
  const userEnv = SP.makeEnv();
  for (const [n, t] of sys.env.typeNames) { const g = sys.typeGroup.get(n) || 'core'; if (headers.has(g)) userEnv.typeNames.set(n, t); else userEnv.hidden = (userEnv.hidden || new Map()).set(n, g); }
  for (const [n, t] of sys.env.structs) userEnv.structs.set(n, t);
  for (const [n, c] of sys.env.enumConsts) userEnv.enumConsts.set(n, c);
  userEnv.headerFileOf = g => { for (const [f, x] of Object.entries(hal.headerFiles)) if (x === g || (Array.isArray(x) && x[0] === g)) return f; return g; };
  let ast;
  try { ast = SP.parseTokens(pp.tokens, userEnv); }
  catch (e) { if (e instanceof CompileError) return { ok: false, errors: [e], warnings: pp.warnings }; throw e; }
  const syms = wrapSymbols(sys.symbols, hal);
  for (const [k, v] of syms) if (v.k === 'object') syms.set(k, Object.assign({}, v, { addr: board.layout.sys.base + (SP.SYSOBJ[k] || 0) }));
  const comp = new SP.Compiler(vm, Object.assign({}, sys, { symbols: syms }), board);
  for (const h of headers) comp.headers.add(h);
  comp.userEnv = userEnv;
  let prog;
  try { prog = comp.compile(ast); }
  catch (e) { if (e instanceof CompileError) return { ok: false, errors: [e], warnings: pp.warnings.concat(comp.warnings) }; throw e; }
  prog.vm = vm;
  return { ok: true, program: prog, vm, warnings: pp.warnings.concat(comp.warnings), sizes: { data: prog.dataEnd - vm.layout.data.base, rtc: prog.rtcEnd - vm.layout.rtc.base } };
}
function wrapSymbols(symbols, hal) {
  const m = new Map(symbols);
  for (const [k, v] of m) {
    if (v.header) {
      const f = Object.entries(hal.headerFiles).find(([, g]) => g === v.header || (Array.isArray(g) && g.includes(v.header)));
      if (f) m.set(k, Object.assign({}, v, { headerFile: f[0] }));
    }
  }
  return m;
}
SP.compileSketch = compileSketch;

/* ---------------- the VM ---------------- */
class VM {
  constructor(board) {
    const L = board.layout;
    this.layout = L;
    this.board = board;
    this.funcs = [null];
    this.stmtCost = board.stmtUs || 2;
    this.slice = 1000;
    this.debt = 0;
    this.line = null;
    this.depth = 0;
    this.objs = new Map();
    this.warnSeen = new Set();
    this.runtimeWarnings = [];
    this.rand = SP.rng(board.seed || 1234);
    this.garbageBuf = new Uint8Array(4096);
    for (let i = 0; i < 4096; i++) this.garbageBuf[i] = Math.floor(this.rand() * 256);
    this.resetMemory(false);
  }
  registerFunc(info) { this.funcs.push(info); return 0x400d0000 + (this.funcs.length - 1) * 16; }
  funcById(id) { const i = (id - 0x400d0000) / 16; return this.funcs[i] || null; }
  resetMemory(keepRTC) {
    const L = this.layout;
    let rtcSave = null;
    if (keepRTC && this.mem) rtcSave = this.mem.bytes(L.rtc.base, L.rtc.size);
    const regions = [
      { name: 'rodata', base: L.rodata.base, size: L.rodata.size, ro: true },
      { name: 'data', base: L.data.base, size: L.data.size },
      { name: 'rtc', base: L.rtc.base, size: L.rtc.size },
      { name: 'stack', base: L.stack.base, size: L.stack.size },
      { name: 'cbstack', base: L.cbstack.base, size: L.cbstack.size },
      { name: 'temp', base: L.temp.base, size: L.temp.size },
      { name: 'heap', base: L.heap.base, size: L.heap.size },
      { name: 'sys', base: L.sys.base, size: L.sys.size },
    ];
    if (L.psram && this.board.psramEnabled) regions.push({ name: 'psram', base: L.psram.base, size: L.psram.size });
    this.mem = new Memory(regions);
    if (rtcSave) this.mem.setBytes(L.rtc.base, rtcSave, true);
    this.heap = new Heap(this.mem, L.heap.base, L.heap.size, 'internal');
    this.psram = (L.psram && this.board.psramEnabled) ? new Heap(this.mem, L.psram.base, L.psram.size, 'psram') : null;
    this.sp = L.stack.base + L.stack.size;
    this.stackLimit = L.stack.base;
    this.tempCur = L.temp.base;
    this.objs = new Map();
    this.cstrCache = new Map();
    this.depth = 0;
    this.debt = 0;
    if (this.hw && this.hw.initSysObjects) this.hw.initSysObjects(this);
  }
  garbage(a, n) {
    let off = 0;
    while (off < n) { const k = Math.min(n - off, 4096); const start = Math.floor(this.rand() * (4096 - k + 1)); this.mem.setBytes(a + off, this.garbageBuf.subarray(start, start + k), true); off += k; }
  }
  tempAlloc(size) {
    const L = this.layout.temp;
    size = Math.ceil(Math.max(1, size) / 8) * 8;
    if (this.tempCur + size > L.base + L.size) this.tempCur = L.base;
    const a = this.tempCur; this.tempCur += size;
    return a;
  }
  malloc(n, psram) {
    const h = psram ? this.psram : this.heap;
    if (!h) return 0;
    const a = h.alloc(n);
    if (a) this.garbage(a, Math.min(n, 65536));
    return a;
  }
  free(a) {
    if (!a) return;
    if (this.heap.owns(a)) { if (!this.heap.free(a)) throw new Fault('abort()', 'free(): invalid pointer or double free — CORRUPT HEAP'); return; }
    if (this.psram && this.psram.owns(a)) { if (!this.psram.free(a)) throw new Fault('abort()', 'free(): invalid pointer or double free — CORRUPT HEAP'); return; }
    throw new Fault('abort()', 'free(): pointer was not allocated with malloc — CORRUPT HEAP');
  }
  cstrFor(key, text) {
    const old = this.cstrCache.get(key);
    if (old && old.text === text) return old.addr;
    if (old) this.heap.free(old.addr);
    const bytes = new TextEncoder().encode(text);
    const a = this.heap.alloc(bytes.length + 1);
    if (!a) throw new Fault('abort()', 'out of memory while building a C string');
    this.mem.setBytes(a, bytes); this.mem.w8(a + bytes.length, 0);
    this.cstrCache.set(key, { addr: a, text });
    return a;
  }
  objGet(a, cls) {
    if (!this.objs.has(a)) {
      if (!this.mem.region(a)) throw new Fault('LoadProhibited', 'object at invalid address 0x' + (a >>> 0).toString(16));
      return cls.spec.defaultValue(this);
    }
    return this.objs.get(a);
  }
  objSet(a, cls, v) {
    if (!this.mem.region(a)) throw new Fault('StoreProhibited', 'object at invalid address 0x' + (a >>> 0).toString(16));
    this.objs.set(a, cls.spec.copy ? cls.spec.copy(this, v) : v);
  }
  destroyLocal(a, cls) {
    const v = this.objs.get(a);
    if (v !== undefined && cls.spec.destroy) cls.spec.destroy(this, v);
    this.objs.delete(a);
    this.cstrCache.delete(a);
  }
  boundsWarn(at, k, n) { this.warnOnce('bounds:' + (at && at.line), `line ${at ? at.line : '?'}: index ${k} is outside the array of ${n} (on the chip this silently overwrites other variables)`); }
  warnOnce(key, msg) { if (this.warnSeen.has(key)) return; this.warnSeen.add(key); this.runtimeWarnings.push(msg); if (this.onWarn) this.onWarn(msg); }
  *callUser(f, vals) {
    if (++this.depth > 48) { this.depth = 0; throw new Fault('Stack canary watchpoint triggered (loopTask)', 'too much recursion: the call stack overflowed'); }
    const size = f.frameSize;
    const base = this.sp - size;
    if (base < this.stackLimit) { this.depth = 0; throw new Fault('Stack canary watchpoint triggered (loopTask)', `stack overflow in ${f.name}() — the ${this.layout.stack.size}-byte stack is full (big local arrays belong in globals or the heap)`); }
    const saveSp = this.sp;
    this.sp = base;
    this.garbage(base, size);
    const fr = { base, ret: undefined, f };
    const ps = f.paramSlots;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (p.anon) continue;
      if (p.ref) this.mem.write(base + p.offset, 4, vals[i]);
      else p.store(base + p.offset, vals[i]);
    }
    try {
      yield* f.body(fr);
    } finally {
      for (const o of f.objParams || []) this.destroyLocal(base + o.off, o.cls);
      this.sp = saveSp;
      this.depth--;
    }
    if (f.hasReturnValue && fr.ret === undefined) return SP.wrapper(f.type.canon.ret.canon.k === 'float' ? T.int : f.type.canon.ret)(Math.floor(this.rand() * 65536));
    return fr.ret;
  }
  /* Run a callback (e.g. ESP-NOW receive) to completion on the Wi-Fi task's own stack. */
  runCallback(fnId, args, maxSteps) {
    const f = this.funcById(fnId);
    if (!f) throw new Fault('InstrFetchProhibited', 'callback pointer does not point to a function');
    const save = { sp: this.sp, limit: this.stackLimit, line: this.line, debt: this.debt, depth: this.depth };
    this.sp = this.layout.cbstack.base + this.layout.cbstack.size;
    this.stackLimit = this.layout.cbstack.base;
    this.depth = 0;
    let used = 0;
    try {
      const g = this.callUser(f, args);
      let r = g.next();
      let steps = 0;
      while (!r.done) {
        const y = r.value;
        if (y && (y.t === 'run' || y.t === 'delay')) used += y.us || 0;
        if (y && y.t === 'delay') this.warnOnce('cbdelay', 'delay() inside a radio callback blocks the Wi-Fi task: keep callbacks short');
        if (y && (y.t === 'block' || y.t === 'deepsleep')) throw new Fault('abort()', 'a radio callback tried to wait or sleep');
        if (++steps > (maxSteps || 200000)) throw new Fault('Task watchdog got triggered', 'a radio callback ran too long and blocked the Wi-Fi task');
        r = g.next();
      }
      return { value: r.value, us: used + this.debt - save.debt };
    } finally {
      this.sp = save.sp; this.stackLimit = save.limit; this.line = save.line; this.debt = save.debt; this.depth = save.depth;
    }
  }
}
SP.VM = VM;

/* The main task: global initialisers, setup(), then loop() forever.
   keepRTC: waking from deep sleep keeps RTC_DATA_ATTR values. */
SP.runProgram = function* (vm, prog, keepRTC) {
  vm.resetMemory(keepRTC);
  for (const r of prog.rodata) vm.mem.setBytes(r.addr, r.bytes, true);
  const dummyFr = { base: vm.sp, ret: undefined };
  for (const it of prog.inits) {
    if (it.rtc && keepRTC) continue;
    if (!it.init) continue;
    vm.line = it.at;
    if (it.init.isGen) yield* it.init(it.sym.addr, dummyFr); else it.init(it.sym.addr, dummyFr);
  }
  yield* vm.callUser(prog.setup, []);
  for (;;) {
    yield* vm.callUser(prog.loop, []);
    vm.debt += 20;
    if (vm.debt >= vm.slice) { const d = vm.debt; vm.debt = 0; yield { t: 'run', us: d }; }
  }
};
})(typeof globalThis !== 'undefined' ? globalThis : this);
