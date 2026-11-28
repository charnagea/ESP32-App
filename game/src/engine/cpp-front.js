/* Night Shift — C++ front end: types, lexer, preprocessor, parser.
   A teaching interpreter for the subset of Arduino C++ that the Smart Post firmware uses.
   Messages imitate GCC so that what you learn here reads the same in Arduino IDE. */
(function (G) {
'use strict';
const SP = G.SP = G.SP || {};

class CompileError extends Error {
  constructor(msg, at, severity) {
    super(msg);
    this.at = at ? { file: at.file, line: at.line, col: at.col } : null;
    this.severity = severity || 'error';
  }
}
SP.CompileError = CompileError;

/* ============================== Types ============================== */
const T = SP.T = {};
function mk(o) { o.canon = o; return o; }
function intT(name, size, signed, extra) { return mk(Object.assign({ k: 'int', name, size, align: size, signed }, extra || {})); }
T.void = mk({ k: 'void', name: 'void', size: 1, align: 1 });
T.bool = intT('bool', 1, false, { isBool: true });
T.char = intT('char', 1, true);
T.schar = intT('signed char', 1, true);
T.uchar = intT('unsigned char', 1, false);
T.short = intT('short int', 2, true);
T.ushort = intT('short unsigned int', 2, false);
T.int = intT('int', 4, true);
T.uint = intT('unsigned int', 4, false);
T.long = intT('long int', 4, true);
T.ulong = intT('long unsigned int', 4, false);
T.llong = intT('long long int', 8, true);
T.ullong = intT('long long unsigned int', 8, false);
T.float = mk({ k: 'float', name: 'float', size: 4, align: 4 });
T.double = mk({ k: 'float', name: 'double', size: 8, align: 8 });
T.nullptr = mk({ k: 'nullptr', name: 'std::nullptr_t', size: 4, align: 4 });

function alias(name, t) { const a = Object.create(t); a.name = name; a.isAlias = true; return a; }
function qual(t, c, v) {
  if (!c && !v) return t;
  const q = Object.create(t);
  if (c) q.isConst = true;
  if (v) q.isVolatile = true;
  return q;
}
function unqual(t) { let u = t; while (u && (Object.prototype.hasOwnProperty.call(u, 'isConst') || Object.prototype.hasOwnProperty.call(u, 'isVolatile'))) u = Object.getPrototypeOf(u); return u; }
function ptrT(to) { return mk({ k: 'ptr', to, size: 4, align: 4 }); }
function arrT(of, n) { return mk({ k: 'arr', of, n, size: n == null ? 0 : of.size * n, align: of.align }); }
function funcT(ret, params, variadic) { return mk({ k: 'func', ret, params, variadic: !!variadic, size: 1, align: 1 }); }
function structT(name, kw) { return mk({ k: 'struct', name, kw: kw || 'struct', fields: [], size: 0, align: 1, complete: false }); }
function classT(name, spec) { return mk({ k: 'class', name, size: 16, align: 4, spec }); }
Object.assign(SP, { alias, qual, unqual, ptrT, arrT, funcT, structT, classT });

function typeStr(t) {
  if (!t) return '?';
  const c = t.isConst ? 'const ' : '';
  switch (t.k) {
    case 'ptr': { const to = t.to && (t.to.canon || t.to); if (to && to.k === 'func') return typeStr(to) + (t.isConst ? ' const' : ''); return typeStr(t.to) + '*' + (t.isConst ? ' const' : ''); }
    case 'arr': return typeStr(t.of) + ' [' + (t.n == null ? '' : t.n) + ']';
    case 'func': return typeStr(t.ret) + ' (*)(' + t.params.map(typeStr).join(', ') + (t.variadic ? (t.params.length ? ', ...' : '...') : '') + ')';
    case 'struct': return c + (t.name || '<unnamed struct>');
    case 'enum': return c + (t.name || '<unnamed enum>');
    default: return c + t.name;
  }
}
SP.typeStr = typeStr;
function isInt(t) { t = t && t.canon; return t && (t.k === 'int' || t.k === 'enum'); }
function isArith(t) { t = t && t.canon; return t && (t.k === 'int' || t.k === 'enum' || t.k === 'float'); }
function isPtr(t) { return t && t.canon.k === 'ptr'; }
function isScalar(t) { return isArith(t) || isPtr(t) || (t && t.canon.k === 'nullptr'); }
Object.assign(SP, { isInt, isArith, isPtr, isScalar });

function sameType(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const A = a.canon, B = b.canon;
  if (A === B) return true;
  if (A.k !== B.k) return false;
  if (A.k === 'ptr') return !!a.to.isConst === !!b.to.isConst && sameType(A.to, B.to);
  if (A.k === 'arr') return A.n === B.n && sameType(A.of, B.of);
  if (A.k === 'func') return sameType(A.ret, B.ret) && A.params.length === B.params.length && A.variadic === B.variadic && A.params.every((p, i) => sameParam(p, B.params[i]));
  if (A.k === 'int') return A.size === B.size && A.signed === B.signed && !!A.isBool === !!B.isBool && (A.name === B.name || (A.size === 4 && A.signed === B.signed && /long/.test(A.name) === /long/.test(B.name)));
  return false;
}
function sameParam(a, b) {
  if (a.canon.k === 'ptr' && b.canon.k === 'ptr') return !!a.canon.to.isConst === !!b.canon.to.isConst && sameType(a.canon.to, b.canon.to);
  return sameType(a, b);
}
SP.sameType = sameType;

function layoutStruct(st, fields, packed, isUnion) {
  let off = 0, align = 1, size = 0;
  st.fields = [];
  for (const f of fields) {
    const a = packed ? 1 : Math.max(1, f.type.align);
    if (f.type.canon.k === 'struct' && !f.type.canon.complete) throw new CompileError(`field '${f.name}' has incomplete type '${typeStr(f.type)}'`, f.tok);
    if (isUnion) { st.fields.push({ name: f.name, type: f.type, offset: 0, init: f.init, tok: f.tok }); size = Math.max(size, f.type.size); }
    else {
      off = Math.ceil(off / a) * a;
      st.fields.push({ name: f.name, type: f.type, offset: off, init: f.init, tok: f.tok });
      off += f.type.size;
      size = off;
    }
    align = Math.max(align, a);
  }
  st.align = packed ? 1 : align;
  st.size = Math.max(1, Math.ceil(size / st.align) * st.align);
  if (fields.length === 0) st.size = 1;
  st.packed = !!packed;
  st.complete = true;
}
SP.layoutStruct = layoutStruct;

/* ============================== Lexer ============================== */
function splitLines(text) {
  let out = '';
  const n = text.length;
  for (let i = 0; i < n;) {
    const c = text[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && text[j] !== c && text[j] !== '\n') { if (text[j] === '\\') j++; j++; }
      out += text.slice(i, Math.min(j + 1, n)); i = j + 1; continue;
    }
    if (c === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
    if (c === '/' && text[i + 1] === '*') {
      let j = text.indexOf('*/', i + 2); if (j < 0) j = n;
      out += text.slice(i, j + 2).replace(/[^\n]/g, ' '); i = j + 2; continue;
    }
    out += c; i++;
  }
  const phys = out.split('\n');
  const lines = [];
  for (let k = 0; k < phys.length; k++) {
    let s = phys[k];
    const start = k + 1;
    while (/\\\s*$/.test(s) && k + 1 < phys.length) { s = s.replace(/\\\s*$/, ' ') + phys[++k]; lines.push(null); }
    lines.push({ text: s, line: start });
  }
  return lines.filter(Boolean);
}

const RE_TOK = /([A-Za-z_]\w*)|(0[xX][0-9a-fA-F]+[uUlL]*|0[bB][01]+[uUlL]*|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?[fFuUlL]*)|("(?:\\.|[^"\\])*")|('(?:\\.|[^'\\])+')|(>>=|<<=|\.\.\.|->|\+\+|--|<<|>>|<=|>=|==|!=|&&|\|\||\+=|-=|\*=|\/=|%=|&=|\|=|\^=|::|##|[-+*/%&|^~!=<>?:;,.()[\]{}#])/y;
function tokenizeLine(text, line, file) {
  const toks = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    while (i < n && /\s/.test(text[i])) i++;
    if (i >= n) break;
    RE_TOK.lastIndex = i;
    const m = RE_TOK.exec(text);
    const at = { file, line, col: i + 1 };
    if (!m) {
      if (text[i] === '"') throw new CompileError('missing terminating " character', at);
      if (text[i] === "'") throw new CompileError("missing terminating ' character", at);
      throw new CompileError(`stray '${text[i]}' in program`, at);
    }
    i = RE_TOK.lastIndex;
    const t = m[1] ? 'id' : m[2] ? 'num' : m[3] ? 'str' : m[4] ? 'chr' : 'op';
    toks.push({ t, v: m[0], file, line, col: at.col });
  }
  return toks;
}
SP.tokenizeLine = tokenizeLine;

/* =========================== Preprocessor =========================== */
function preprocess(files, mainName, opts) {
  opts = opts || {};
  const macros = new Map();
  for (const [k, v] of Object.entries(opts.defines || {})) {
    const fm = /^(\w+)\((.*)\)$/.exec(k);
    if (fm) {
      const params = fm[2].split(',').map(x => x.trim()).filter(Boolean);
      const variadic = params[params.length - 1] === '...';
      if (variadic) params.pop();
      macros.set(fm[1], { params, variadic, body: tokenizeLine(String(v), 0, '<built-in>') });
    } else macros.set(k, { params: null, body: tokenizeLine(String(v), 0, '<built-in>') });
  }
  const out = [];
  const once = new Set();
  const headers = new Set();
  const warnings = [];
  const known = opts.knownHeaders || {};

  function expand(toks) {
    const res = [];
    for (let i = 0; i < toks.length; i++) {
      const tk = toks[i];
      if (tk.t === 'id' && macros.has(tk.v) && !(tk.hide && tk.hide.has(tk.v))) {
        const mac = macros.get(tk.v);
        const hide = new Set(tk.hide || []); hide.add(tk.v);
        if (!mac.params) {
          res.push(...expand(mac.body.map(b => Object.assign({}, b, { file: tk.file, line: tk.line, col: tk.col, hide }))));
          continue;
        }
        const nx = toks[i + 1];
        if (nx && nx.t === 'op' && nx.v === '(') {
          let depth = 0, j;
          let args = [[]];
          for (j = i + 1; j < toks.length; j++) {
            const v = toks[j];
            if (v.t === 'op' && v.v === '(') { depth++; if (depth === 1) continue; }
            else if (v.t === 'op' && v.v === ')') { depth--; if (depth === 0) break; }
            else if (v.t === 'op' && v.v === ',' && depth === 1) { args.push([]); continue; }
            args[args.length - 1].push(v);
          }
          if (j >= toks.length) throw new CompileError(`unterminated argument list invoking macro "${tk.v}"`, tk);
          if (args.length === 1 && args[0].length === 0 && (mac.params.length === 0)) args = [];
          if (!mac.variadic && args.length !== mac.params.length) {
            throw new CompileError(`macro "${tk.v}" ${args.length > mac.params.length ? 'passed ' + args.length + ' arguments, but takes just ' + mac.params.length : 'requires ' + mac.params.length + ' arguments, but only ' + args.length + ' given'}`, tk);
          }
          const map = new Map();
          mac.params.forEach((p, k) => map.set(p, expand(args[k] || [])));
          if (mac.variadic) {
            const extra = args.slice(mac.params.length);
            const va = [];
            extra.forEach((a, k) => { if (k) va.push({ t: 'op', v: ',', file: tk.file, line: tk.line, col: tk.col }); va.push(...a); });
            map.set('__VA_ARGS__', expand(va));
          }
          const body = [];
          for (const b of mac.body) {
            if (b.t === 'id' && map.has(b.v)) body.push(...map.get(b.v).map(x => Object.assign({}, x, { hide: new Set([...(x.hide || []), ...hide]) })));
            else body.push(Object.assign({}, b, { file: tk.file, line: tk.line, col: tk.col, hide }));
          }
          res.push(...expand(body));
          i = j;
          continue;
        }
      }
      res.push(tk);
    }
    return res;
  }

  function evalIf(rest, at) {
    let toks = tokenizeLine(rest, at.line, at.file);
    const pre = [];
    for (let i = 0; i < toks.length; i++) {
      if (toks[i].t === 'id' && toks[i].v === 'defined') {
        let name;
        if (toks[i + 1] && toks[i + 1].v === '(') { name = toks[i + 2] && toks[i + 2].v; i += 3; }
        else { name = toks[i + 1] && toks[i + 1].v; i += 1; }
        pre.push({ t: 'num', v: macros.has(name) ? '1' : '0', file: at.file, line: at.line, col: 1 });
      } else pre.push(toks[i]);
    }
    toks = expand(pre).map(t => t.t === 'id' ? Object.assign({}, t, { t: 'num', v: t.v === 'true' ? '1' : '0' }) : t);
    let p = 0;
    const peek = () => toks[p], nx = () => toks[p++];
    const num = s => { s = s.replace(/[uUlL]+$/, ''); return /^0[xX]/.test(s) ? parseInt(s, 16) : /^0[bB]/.test(s) ? parseInt(s.slice(2), 2) : parseInt(s, 10); };
    const PREC = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
    function unary() {
      const t = nx();
      if (!t) throw new CompileError('#if with no expression', at);
      if (t.v === '(') { const v = cond(); nx(); return v; }
      if (t.v === '!') return unary() ? 0 : 1;
      if (t.v === '-') return -unary();
      if (t.v === '~') return ~unary();
      if (t.t === 'num') return num(t.v);
      if (t.t === 'chr') return t.v.charCodeAt(1);
      throw new CompileError(`token "${t.v}" is not valid in preprocessor expressions`, at);
    }
    function bin(min) {
      let l = unary();
      for (;;) {
        const t = peek();
        if (!t || t.t !== 'op' || !(t.v in PREC) || PREC[t.v] < min) return l;
        nx();
        const r = bin(PREC[t.v] + 1);
        switch (t.v) {
          case '||': l = (l || r) ? 1 : 0; break; case '&&': l = (l && r) ? 1 : 0; break;
          case '|': l |= r; break; case '^': l ^= r; break; case '&': l &= r; break;
          case '==': l = l === r ? 1 : 0; break; case '!=': l = l !== r ? 1 : 0; break;
          case '<': l = l < r ? 1 : 0; break; case '>': l = l > r ? 1 : 0; break;
          case '<=': l = l <= r ? 1 : 0; break; case '>=': l = l >= r ? 1 : 0; break;
          case '<<': l <<= r; break; case '>>': l >>= r; break;
          case '+': l += r; break; case '-': l -= r; break; case '*': l *= r; break;
          case '/': if (!r) throw new CompileError('division by zero in #if', at); l = Math.trunc(l / r); break;
          case '%': if (!r) throw new CompileError('division by zero in #if', at); l %= r; break;
        }
      }
    }
    function cond() {
      const c = bin(1);
      if (peek() && peek().v === '?') { nx(); const a = cond(); nx(); const b = cond(); return c ? a : b; }
      return c;
    }
    return cond();
  }

  function processFile(name, text, depth) {
    if (depth > 16) throw new CompileError('#include nested too deeply', { file: name, line: 1, col: 1 });
    const lines = splitLines(text);
    const cond = [];
    let pending = [];
    const flush = () => { if (pending.length) { out.push(...expand(pending)); pending = []; } };
    const active = () => cond.every(c => c.active);
    for (const L of lines) {
      const m = /^\s*#\s*(\w*)(.*)$/.exec(L.text);
      if (m) {
        const dir = m[1], rest = m[2];
        const at = { file: name, line: L.line, col: L.text.indexOf('#') + 1 };
        if (dir === 'if' || dir === 'ifdef' || dir === 'ifndef') {
          const parent = active();
          let val = false;
          if (parent) {
            if (dir === 'if') val = !!evalIf(rest, at);
            else {
              const nm = rest.trim().split(/\s+/)[0];
              if (!nm) throw new CompileError(`no macro name given in #${dir} directive`, at);
              val = dir === 'ifdef' ? macros.has(nm) : !macros.has(nm);
            }
          }
          cond.push({ active: parent && val, taken: val, parent, at });
          continue;
        }
        if (dir === 'elif') {
          const c = cond[cond.length - 1];
          if (!c) throw new CompileError('#elif without #if', at);
          if (c.taken) c.active = false; else { const v = c.parent && !!evalIf(rest, at); c.active = v; c.taken = v; }
          continue;
        }
        if (dir === 'else') {
          const c = cond[cond.length - 1];
          if (!c) throw new CompileError('#else without #if', at);
          c.active = c.parent && !c.taken; c.taken = true;
          continue;
        }
        if (dir === 'endif') {
          if (!cond.length) throw new CompileError('#endif without #if', at);
          cond.pop();
          continue;
        }
        if (!active()) continue;
        flush();
        if (dir === 'define') {
          const d = /^\s*([A-Za-z_]\w*)(\(([^)]*)\))?\s*(.*)$/.exec(rest);
          if (!d) throw new CompileError('macro names must be identifiers', at);
          let params = null, variadic = false;
          if (d[2] !== undefined) {
            params = d[3].split(',').map(s => s.trim()).filter(Boolean);
            if (params.length && params[params.length - 1] === '...') { variadic = true; params.pop(); }
          }
          const body = tokenizeLine(d[4], L.line, name);
          if (body.some(b => b.t === 'op' && (b.v === '#' || b.v === '##'))) throw new CompileError('the # and ## macro operators are not supported by this simulator', at);
          if (macros.has(d[1]) && opts.warnRedefine) warnings.push(new CompileError(`"${d[1]}" redefined`, at, 'warning'));
          macros.set(d[1], { params, variadic, body });
        } else if (dir === 'undef') {
          macros.delete(rest.trim());
        } else if (dir === 'include') {
          const q = /^\s*(?:"([^"]+)"|<([^>]+)>)/.exec(rest);
          if (!q) throw new CompileError('#include expects "FILENAME" or <FILENAME>', at);
          const fname = q[1] || q[2];
          if (q[1] && Object.prototype.hasOwnProperty.call(files, fname)) {
            if (!once.has(fname)) processFile(fname, files[fname], depth + 1);
          } else if (Object.prototype.hasOwnProperty.call(known, fname)) {
            headers.add(fname);
          } else {
            throw new CompileError(`${fname}: No such file or directory`, at, 'fatal');
          }
        } else if (dir === 'pragma') {
          if (/^\s*once\b/.test(rest)) once.add(name);
        } else if (dir === 'error') {
          throw new CompileError('#error' + rest, at);
        } else if (dir === 'warning') {
          warnings.push(new CompileError('#warning' + rest, at, 'warning'));
        } else if (dir !== '') {
          throw new CompileError(`invalid preprocessing directive #${dir}`, at);
        }
        continue;
      }
      if (!active()) continue;
      pending.push(...tokenizeLine(L.text, L.line, name));
    }
    flush();
    if (cond.length) throw new CompileError('unterminated #' + 'if', cond[cond.length - 1].at);
  }
  processFile(mainName, files[mainName], 0);
  return { tokens: out, headers, warnings, macros };
}
SP.preprocess = preprocess;

/* ============================== Parser ============================== */
function unescape(s, at) {
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    let c = s[i];
    if (c !== '\\') {
      const code = s.codePointAt(i);
      if (code > 0x7f) { const enc = new TextEncoder().encode(String.fromCodePoint(code)); bytes.push(...enc); if (code > 0xffff) i++; }
      else bytes.push(code);
      continue;
    }
    c = s[++i];
    switch (c) {
      case 'n': bytes.push(10); break; case 'r': bytes.push(13); break; case 't': bytes.push(9); break;
      case '0': case '1': case '2': case '3': case '4': case '5': case '6': case '7': {
        let v = 0, k = 0;
        while (k < 3 && /[0-7]/.test(s[i])) { v = v * 8 + (s.charCodeAt(i) - 48); i++; k++; }
        i--; bytes.push(v & 255); break;
      }
      case 'x': { let v = 0; i++; while (/[0-9a-fA-F]/.test(s[i] || '')) { v = v * 16 + parseInt(s[i], 16); i++; } i--; bytes.push(v & 255); break; }
      case 'a': bytes.push(7); break; case 'b': bytes.push(8); break; case 'f': bytes.push(12); break; case 'v': bytes.push(11); break;
      case '\\': bytes.push(92); break; case '"': bytes.push(34); break; case "'": bytes.push(39); break; case '?': bytes.push(63); break;
      default: throw new CompileError(`unknown escape sequence: '\\${c}'`, at);
    }
  }
  return bytes;
}

const BASIC_KW = new Set(['void', 'bool', 'char', 'int', 'float', 'double', 'short', 'long', 'signed', 'unsigned']);
const SPEC_KW = new Set(['const', 'volatile', 'static', 'extern', 'inline', 'constexpr', 'register', 'struct', 'class', 'union', 'enum', 'typedef', '__attribute__', 'RTC_DATA_ATTR', 'RTC_NOINIT_ATTR', 'IRAM_ATTR', 'DRAM_ATTR', 'auto']);
const KEYWORDS = new Set([...BASIC_KW, ...SPEC_KW, 'if', 'else', 'while', 'do', 'for', 'switch', 'case', 'default', 'break', 'continue', 'return', 'goto', 'sizeof', 'true', 'false', 'nullptr', 'new', 'delete', 'this', 'template', 'typename', 'namespace', 'using', 'public', 'private', 'protected', 'operator', 'virtual', 'try', 'catch', 'throw']);
SP.KEYWORDS = KEYWORDS;
const BINPREC = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);

function basicType(sign, size, basic, at) {
  if (basic === 'void') return T.void;
  if (basic === 'bool') return T.bool;
  if (basic === 'float') return T.float;
  if (basic === 'double') return size === 'long' ? alias('long double', T.double) : T.double;
  if (basic === 'char') return sign === 'unsigned' ? T.uchar : sign === 'signed' ? T.schar : T.char;
  if (size === 'short') return sign === 'unsigned' ? T.ushort : T.short;
  if (size === 'long') return sign === 'unsigned' ? T.ulong : T.long;
  if (size === 'longlong') return sign === 'unsigned' ? T.ullong : T.llong;
  if (basic === 'int' || sign) return sign === 'unsigned' ? T.uint : T.int;
  return null;
}

class Parser {
  constructor(tokens, env) {
    this.toks = tokens;
    this.i = 0;
    this.env = env;
    const last = tokens[tokens.length - 1];
    this.EOF = { t: 'eof', v: '', file: last ? last.file : '', line: last ? last.line : 1, col: last ? last.col + 1 : 1 };
  }
  peek(o) { return this.toks[this.i + (o || 0)] || this.EOF; }
  next() { return this.toks[this.i++] || this.EOF; }
  is(v, o) { const t = this.peek(o); return t.t !== 'str' && t.t !== 'chr' && t.t !== 'num' && t.v === v; }
  accept(v) { return this.is(v) ? this.next() : null; }
  desc(t) {
    if (t.t === 'eof') return 'end of input';
    if (t.t === 'op') return `'${t.v}' token`;
    if (t.t === 'num') return 'numeric constant';
    if (t.t === 'str') return 'string constant';
    return `'${t.v}'`;
  }
  expect(v) {
    if (this.is(v)) return this.next();
    const t = this.peek();
    const prev = this.toks[this.i - 1];
    if (v === ';' && prev && t.line > prev.line) throw new CompileError(`expected ';' before ${this.desc(t)}`, { file: prev.file, line: prev.line, col: prev.col + prev.v.length });
    throw new CompileError(`expected '${v}' before ${this.desc(t)}`, t);
  }
  err(msg, t) { throw new CompileError(msg, t || this.peek()); }

  isTypeName(t) { return t.t === 'id' && this.env.typeNames.has(t.v) && !this.env.shadow.has(t.v); }
  isDeclStart(o) {
    const t = this.peek(o || 0);
    if (t.t === 'op') return t.v === '[' && this.is('[', (o || 0) + 1);
    if (t.t !== 'id') return false;
    if (BASIC_KW.has(t.v) || SPEC_KW.has(t.v)) return t.v !== 'sizeof';
    if (this.isTypeName(t)) {
      const n = this.peek((o || 0) + 1);
      if (n.t === 'op' && (n.v === '(' || n.v === '.' || n.v === '->' || n.v === '::')) return false;
      return true;
    }
    return false;
  }

  /* ---- attributes ---- */
  gnuAttr(attrs) {
    this.next();
    this.expect('('); this.expect('(');
    let depth = 2;
    while (depth > 0) {
      const t = this.next();
      if (t.t === 'eof') this.err('unterminated __attribute__');
      if (t.v === '(') depth++;
      else if (t.v === ')') depth--;
      else if (t.t === 'id') attrs[t.v.replace(/^__|__$/g, '')] = true;
    }
  }
  cxxAttr(attrs) {
    this.next(); this.next();
    while (!(this.is(']') && this.is(']', 1))) { const t = this.next(); if (t.t === 'eof') this.err("expected ']]'"); if (t.t === 'id') { attrs[t.v] = true; attrs['cxx:' + t.v] = true; } }
    this.next(); this.next();
  }

  /* ---- declaration specifiers ---- */
  specs(opts) {
    opts = opts || {};
    const s = { storage: {}, attrs: {}, base: null, at: this.peek() };
    let sign = null, size = null, basic = null, named = false, isConst = false, isVol = false;
    for (;;) {
      const t = this.peek();
      if (t.t === 'op' && t.v === '[' && this.is('[', 1)) { this.cxxAttr(s.attrs); continue; }
      if (t.t !== 'id') break;
      const v = t.v;
      if (v === 'const') { this.next(); isConst = true; continue; }
      if (v === 'volatile') { this.next(); isVol = true; continue; }
      if (v === 'static' || v === 'extern' || v === 'inline' || v === 'constexpr' || v === 'register' || v === 'typedef') {
        this.next(); s.storage[v] = true; if (v === 'constexpr') isConst = true; continue;
      }
      if (v === 'RTC_DATA_ATTR' || v === 'RTC_NOINIT_ATTR') { this.next(); s.storage.rtc = v; continue; }
      if (v === 'IRAM_ATTR' || v === 'DRAM_ATTR') { this.next(); continue; }
      if (v === '__attribute__') { this.gnuAttr(s.attrs); continue; }
      if (v === 'auto') this.err("'auto' type deduction is not supported by this simulator: write the type out");
      if (v === 'unsigned' || v === 'signed') { if (sign) this.err(`'${v}' specified twice`); sign = v; this.next(); continue; }
      if (v === 'short') { size = 'short'; this.next(); continue; }
      if (v === 'long') { size = size === 'long' ? 'longlong' : 'long'; this.next(); continue; }
      if (BASIC_KW.has(v)) {
        if (basic || named) this.err(`two or more data types in declaration of '${this.peek(1).v}'`);
        basic = v; this.next(); continue;
      }
      if (v === 'struct' || v === 'class' || v === 'union') { if (basic || named) break; s.base = this.structSpec(); named = true; continue; }
      if (v === 'enum') { if (basic || named) break; s.base = this.enumSpec(); named = true; continue; }
      if (!basic && !named && !sign && !size && this.isTypeName(t)) {
        s.base = this.env.typeNames.get(v); this.next(); named = true;
        if (this.is('::')) this.err('namespaces are not supported by this simulator');
        continue;
      }
      break;
    }
    if (!s.base) {
      s.base = basicType(sign, size, basic, s.at);
      if (!s.base) {
        if (isConst || isVol || Object.keys(s.storage).length) {
          const t = this.peek();
          if (t.t === 'id') this.err(`'${t.v}' does not name a type`, t);
          this.err(`expected type before ${this.desc(t)}`);
        }
        return null;
      }
    } else if (sign || size || basic) this.err(`two or more data types in declaration`, s.at);
    s.base = qual(s.base, isConst, isVol);
    return s;
  }

  structSpec() {
    const kwTok = this.next();
    const kw = kwTok.v;
    const attrs = {};
    while (this.is('__attribute__') || (this.is('[') && this.is('[', 1))) { if (this.is('[')) this.cxxAttr(attrs); else this.gnuAttr(attrs); }
    let name = null, nameTok = null;
    if (this.peek().t === 'id' && !this.is('{')) { nameTok = this.next(); name = nameTok.v; }
    if (this.is(':')) this.err('inheritance is not supported by this simulator');
    if (!this.is('{')) {
      if (!name) this.err(`expected '{' before ${this.desc(this.peek())}`);
      let st = this.env.structs.get(name);
      if (!st) { st = structT(name, kw); this.env.structs.set(name, st); this.env.typeNames.set(name, st); }
      return st;
    }
    this.next();
    let st = name && this.env.structs.get(name);
    if (st && st.complete) this.err(`redefinition of '${kw} ${name}'`, nameTok);
    if (!st) { st = structT(name, kw); if (name) { this.env.structs.set(name, st); this.env.typeNames.set(name, st); } }
    const fields = [];
    while (!this.accept('}')) {
      if (this.peek().t === 'eof') this.err(`expected '}' at end of input`);
      if (this.accept(';')) continue;
      if (this.is('public') || this.is('private') || this.is('protected')) { this.next(); this.expect(':'); continue; }
      const sp = this.specs();
      if (!sp) { const t = this.peek(); this.err(t.t === 'id' ? `'${t.v}' does not name a type` : `expected unqualified-id before ${this.desc(t)}`); }
      if (this.is(';')) { this.next(); continue; }
      for (;;) {
        const d = this.declarator(sp.base);
        if (!d.name) this.err(`expected unqualified-id before ${this.desc(this.peek())}`);
        if (d.type.k === 'func') this.err('member functions are not supported by this simulator: write a normal function that takes the struct', d.tok);
        if (d.ref) this.err('reference members are not supported by this simulator', d.tok);
        let init = null;
        if (this.accept('=')) init = this.is('{') ? this.initList() : this.assign();
        else if (this.is('{')) init = this.initList();
        if (fields.some(f => f.name === d.name)) this.err(`redeclaration of '${typeStr(d.type)} ${name || ''}::${d.name}'`, d.tok);
        fields.push({ name: d.name, type: d.type, init, tok: d.tok });
        if (!this.accept(',')) break;
      }
      this.expect(';');
    }
    while (this.is('__attribute__')) this.gnuAttr(attrs);
    layoutStruct(st, fields, attrs.packed, kw === 'union');
    return st;
  }

  enumSpec() {
    this.next();
    let scoped = false;
    if (this.is('class') || this.is('struct')) { this.next(); scoped = true; }
    if (scoped) this.err("'enum class' is not supported by this simulator: use a plain enum");
    let name = null;
    if (this.peek().t === 'id' && !this.is('{') && !this.is(':')) name = this.next().v;
    let base = T.int;
    if (this.accept(':')) { const s = this.specs(); if (!s || !isInt(s.base)) this.err('underlying type must be an integral type'); base = s.base; }
    if (!this.is('{')) {
      const e = name && this.env.typeNames.get(name);
      if (!e) this.err(`use of enum '${name}' without previous declaration`);
      return e;
    }
    this.next();
    const en = mk({ k: 'enum', name, base, size: base.size, align: base.align, signed: base.canon.signed, consts: [] });
    if (name) this.env.typeNames.set(name, en);
    let val = 0;
    while (!this.accept('}')) {
      const nt = this.next();
      if (nt.t !== 'id') this.err(`expected identifier before ${this.desc(nt)}`, nt);
      let v = val;
      if (this.accept('=')) v = this.constEval(this.cond());
      this.env.enumConsts.set(nt.v, { type: en, value: Number(v), tok: nt });
      en.consts.push([nt.v, Number(v)]);
      val = Number(v) + 1;
      if (!this.accept(',')) { this.expect('}'); break; }
    }
    return en;
  }

  /* ---- declarators ---- */
  declarator(base, abstractOk) {
    let t = base, ref = false;
    const start = this.peek();
    for (;;) {
      if (this.is('*')) {
        this.next(); t = ptrT(t);
        let c = false, v = false;
        while (this.is('const') || this.is('volatile') || this.is('__restrict')) { const k = this.next().v; if (k === 'const') c = true; else if (k === 'volatile') v = true; }
        t = qual(t, c, v);
        continue;
      }
      if (this.is('&')) { this.next(); ref = true; continue; }
      if (this.is('&&')) this.err('rvalue references are not supported by this simulator');
      break;
    }
    let tok = null, name = null;
    if (this.peek().t === 'id' && !KEYWORDS.has(this.peek().v)) { tok = this.next(); name = tok.v; }
    else if (this.is('(') && (this.is('*', 1) || this.is('&', 1))) this.err('function pointer variables are not supported by this simulator: pass the function name directly');
    else if (!abstractOk) {
      const n = this.peek();
      if (n.t === 'id' && KEYWORDS.has(n.v)) this.err(`expected unqualified-id before '${n.v}'`, n);
      this.err(`expected unqualified-id before ${this.desc(n)}`, n);
    }
    if (this.is('(') && name && (this.is(')', 1) || this.is('...', 1) || this.isDeclStart(1))) {
      const p = this.params();
      while (this.is('const') || this.is('noexcept') || this.is('override')) this.next();
      return { name, tok, ref, type: funcT(t, p.params.map(x => x.type), p.variadic), params: p.params, at: start };
    }
    const dims = [];
    while (this.accept('[')) {
      if (this.is(']')) { this.next(); dims.push(null); continue; }
      const e = this.cond();
      const v = this.constEval(e, 'array bound');
      if (v <= 0) this.err(`size of array ${name ? `'${name}' ` : ''}is ${v <= 0 ? (v === 0 ? 'zero' : 'negative') : ''}`, tok || start);
      dims.push(Number(v));
      this.expect(']');
    }
    for (let k = dims.length - 1; k >= 0; k--) t = arrT(t, dims[k]);
    return { name, tok, ref, type: t, at: start };
  }

  params() {
    this.expect('(');
    const params = [];
    let variadic = false;
    if (this.accept(')')) return { params, variadic };
    if (this.is('void') && this.is(')', 1)) { this.next(); this.next(); return { params, variadic }; }
    for (;;) {
      if (this.accept('...')) { variadic = true; break; }
      const sp = this.specs();
      if (!sp) { const t = this.peek(); this.err(t.t === 'id' ? `'${t.v}' has not been declared` : `expected primary-expression before ${this.desc(t)}`, t); }
      const d = this.declarator(sp.base, true);
      let ty = d.type;
      if (ty.k === 'arr') ty = ptrT(ty.of);
      if (ty.canon.k === 'func') ty = ptrT(ty);
      let def = null;
      if (this.accept('=')) def = this.assign();
      params.push({ name: d.name, type: ty, ref: d.ref, tok: d.tok || sp.at, def });
      if (!this.accept(',')) break;
    }
    this.expect(')');
    return { params, variadic };
  }

  typeId() {
    const sp = this.specs();
    if (!sp) return null;
    const d = this.declarator(sp.base, true);
    if (d.name) this.err(`expected ')' before '${d.name}'`, d.tok);
    if (d.ref) this.err('casts to references are not supported by this simulator');
    return d.type;
  }

  /* ---- constant expressions (array bounds, enum values, case labels) ---- */
  constEval(e, what) {
    const self = this;
    function ev(n) {
      switch (n.k) {
        case 'num': return Number(n.v);
        case 'chr': return n.v;
        case 'bool': return n.v ? 1 : 0;
        case 'id': {
          const c = self.env.enumConsts.get(n.name);
          if (c) return c.value;
          const k = self.env.constVals.get(n.name);
          if (k !== undefined) return k;
          throw new CompileError(what === 'array bound' ? `size of array is not an integral constant-expression` : `'${n.name}' cannot appear in a constant-expression`, n.at);
        }
        case 'un': {
          const v = ev(n.e);
          if (n.op === '-') return -v; if (n.op === '+') return v; if (n.op === '!') return v ? 0 : 1; if (n.op === '~') return ~v;
          break;
        }
        case 'bin': {
          const a = ev(n.l), b = ev(n.r);
          switch (n.op) {
            case '+': return a + b; case '-': return a - b; case '*': return a * b;
            case '/': if (!b) throw new CompileError('division by zero', n.at); return Math.trunc(a / b);
            case '%': return a % b; case '<<': return a * Math.pow(2, b); case '>>': return Math.floor(a / Math.pow(2, b));
            case '&': return a & b; case '|': return a | b; case '^': return a ^ b;
            case '==': return +(a === b); case '!=': return +(a !== b); case '<': return +(a < b); case '>': return +(a > b);
            case '<=': return +(a <= b); case '>=': return +(a >= b); case '&&': return +(a && b); case '||': return +(a || b);
          }
          break;
        }
        case 'cond': return ev(n.c) ? ev(n.a) : ev(n.b);
        case 'cast': return Math.trunc(ev(n.e));
        case 'sizeofT': return n.ty.size;
        case 'offsetof': { const f = n.ty.canon.fields && n.ty.canon.fields.find(x => x.name === n.field); if (f) return f.offset; break; }
      }
      throw new CompileError(`expression is not a constant here`, n.at);
    }
    return ev(e);
  }

  /* ---- expressions ---- */
  expr() {
    let e = this.assign();
    while (this.is(',')) { const at = this.next(); e = { k: 'comma', l: e, r: this.assign(), at }; }
    return e;
  }
  assign() {
    const l = this.cond();
    const t = this.peek();
    if (t.t === 'op' && ASSIGN_OPS.has(t.v)) {
      this.next();
      const r = this.is('{') ? this.initList() : this.assign();
      return { k: 'asg', op: t.v, l, r, at: t };
    }
    return l;
  }
  cond() {
    const c = this.binary(1);
    if (this.is('?')) {
      const at = this.next();
      const a = this.expr();
      this.expect(':');
      const b = this.assign();
      return { k: 'cond', c, a, b, at };
    }
    return c;
  }
  binary(min) {
    let l = this.unary();
    for (;;) {
      const t = this.peek();
      if (t.t !== 'op' || !(t.v in BINPREC) || BINPREC[t.v] < min) return l;
      this.next();
      const r = this.binary(BINPREC[t.v] + 1);
      l = { k: 'bin', op: t.v, l, r, at: t };
    }
  }
  unary() {
    const t = this.peek();
    if (t.t === 'op') {
      switch (t.v) {
        case '++': case '--': this.next(); return { k: 'un', op: t.v + 'pre', e: this.unary(), at: t };
        case '+': case '-': case '!': case '~': case '*': case '&': this.next(); return { k: 'un', op: t.v, e: this.unary(), at: t };
        case '(':
          if (this.isDeclStart(1) && !this.is('[', 1)) {
            this.next();
            const ty = this.typeId();
            this.expect(')');
            if (this.is('{')) this.err('compound literals are not supported by this simulator');
            return { k: 'cast', ty, e: this.unary(), at: t };
          }
          break;
      }
    } else if (t.t === 'id') {
      if (t.v === 'sizeof') {
        this.next();
        if (this.is('(') && this.isDeclStart(1)) { this.next(); const ty = this.typeId(); this.expect(')'); return { k: 'sizeofT', ty, at: t }; }
        return { k: 'sizeofE', e: this.unary(), at: t };
      }
      if (t.v === 'new' || t.v === 'delete') this.err(`'${t.v}' is not supported by this simulator: use malloc()/free() or a static buffer`);
      if (t.v === 'static_cast' || t.v === 'reinterpret_cast' || t.v === 'const_cast') {
        this.next(); this.expect('<'); const ty = this.typeId(); this.expect('>'); this.expect('(');
        const e = this.expr(); this.expect(')');
        return { k: 'cast', ty, e, at: t, style: t.v };
      }
    }
    return this.postfix();
  }
  postfix() {
    let e = this.primary();
    for (;;) {
      const t = this.peek();
      if (t.t !== 'op') return e;
      if (t.v === '(') { this.next(); const args = []; if (!this.is(')')) { for (;;) { args.push(this.assign()); if (!this.accept(',')) break; } } this.expect(')'); e = { k: 'call', f: e, args, at: t }; continue; }
      if (t.v === '[') { this.next(); const i = this.expr(); this.expect(']'); e = { k: 'idx', a: e, i, at: t }; continue; }
      if (t.v === '.' || t.v === '->') {
        this.next();
        const n = this.next();
        if (n.t !== 'id') this.err(`expected unqualified-id before ${this.desc(n)}`, n);
        e = { k: 'mem', e, name: n.v, arrow: t.v === '->', at: n };
        continue;
      }
      if (t.v === '++' || t.v === '--') { this.next(); e = { k: 'un', op: 'post' + t.v, e, at: t }; continue; }
      return e;
    }
  }
  primary() {
    const t = this.next();
    switch (t.t) {
      case 'num': return this.number(t);
      case 'str': {
        let bytes = unescape(t.v.slice(1, -1), t);
        while (this.peek().t === 'str') { const s = this.next(); bytes = bytes.concat(unescape(s.v.slice(1, -1), s)); }
        return { k: 'str', bytes, at: t };
      }
      case 'chr': {
        const b = unescape(t.v.slice(1, -1), t);
        let v = 0; for (const x of b) v = (v << 8) | x;
        return { k: 'chr', v: b.length === 1 ? (b[0] << 24 >> 24) : v, multi: b.length > 1, at: t };
      }
      case 'id': {
        if (t.v === 'true' || t.v === 'false') return { k: 'bool', v: t.v === 'true', at: t };
        if (t.v === 'nullptr') return { k: 'nullptr', at: t };
        if (t.v === 'offsetof') {
          this.expect('(');
          const ty = this.typeId(); if (!ty) this.err('expected type in offsetof');
          this.expect(',');
          const f = this.next();
          this.expect(')');
          return { k: 'offsetof', ty, field: f.v, at: t };
        }
        if (this.isTypeName(t) && this.is('(')) {
          this.next();
          const args = [];
          if (!this.is(')')) { for (;;) { args.push(this.assign()); if (!this.accept(',')) break; } }
          this.expect(')');
          return { k: 'ctor', ty: this.env.typeNames.get(t.v), args, at: t };
        }
        if (BASIC_KW.has(t.v) && this.is('(')) {
          this.next(); const e = this.expr(); this.expect(')');
          return { k: 'cast', ty: basicType(null, null, t.v), e, at: t };
        }
        if (KEYWORDS.has(t.v) && t.v !== 'this') this.err(`expected primary-expression before '${t.v}'`, t);
        if (t.v === 'this') this.err("'this' is not supported by this simulator");
        if (this.is('::')) this.err('namespaces are not supported by this simulator', this.peek());
        return { k: 'id', name: t.v, at: t };
      }
      case 'op':
        if (t.v === '(') { const e = this.expr(); this.expect(')'); return e; }
        if (t.v === '{') { this.i--; return this.initList(); }
        break;
    }
    this.i--;
    this.err(`expected primary-expression before ${this.desc(t)}`, t);
  }
  number(t) {
    let s = t.v;
    const isHex = /^0[xX]/.test(s), isBin = /^0[bB]/.test(s);
    if (!isHex && !isBin && (/[.eE]/.test(s) || /[fF]$/.test(s))) {
      const f = /[fF]$/.test(s);
      if (/[lL]$/.test(s) && !f) s = s.slice(0, -1);
      const v = parseFloat(s.replace(/[fF]$/, ''));
      return { k: 'num', v: f ? Math.fround(v) : v, ty: f ? T.float : T.double, at: t };
    }
    const suf = (/[uUlL]+$/.exec(s) || [''])[0].toLowerCase();
    const digits = s.slice(0, s.length - suf.length);
    let big;
    if (isHex) big = BigInt(digits);
    else if (isBin) big = BigInt('0b' + digits.slice(2));
    else if (/^0\d/.test(digits)) big = BigInt('0o' + digits.slice(1));
    else big = BigInt(digits);
    const u = suf.includes('u'), ll = suf.includes('ll'), l = !ll && suf.includes('l');
    const decimal = !isHex && !isBin && !/^0\d/.test(digits);
    let ty;
    const fits32s = big <= 0x7fffffffn, fits32u = big <= 0xffffffffn, fits64s = big <= 0x7fffffffffffffffn;
    if (ll) ty = u ? T.ullong : (fits64s ? T.llong : T.ullong);
    else if (u) ty = fits32u ? (l ? T.ulong : T.uint) : T.ullong;
    else if (l) ty = fits32s ? T.long : (decimal ? T.llong : (fits32u ? T.ulong : T.llong));
    else if (fits32s) ty = T.int;
    else if (!decimal && fits32u) ty = T.uint;
    else ty = fits64s ? T.llong : T.ullong;
    if (big > 0xffffffffffffffffn) throw new CompileError('integer constant is too large for its type', t);
    return { k: 'num', v: ty.size === 8 ? (ty.signed ? BigInt.asIntN(64, big) : big) : Number(big), ty, at: t };
  }
  initList() {
    const at = this.expect('{');
    const items = [];
    while (!this.accept('}')) {
      let desig = null;
      if (this.is('.') && this.peek(1).t === 'id' && this.is('=', 2)) { this.next(); desig = this.next().v; this.next(); }
      items.push({ desig, e: this.is('{') ? this.initList() : this.assign() });
      if (!this.accept(',')) { this.expect('}'); break; }
    }
    return { k: 'init', items, at };
  }

  /* ---- statements ---- */
  block() {
    const at = this.expect('{');
    const body = [];
    this.env.shadowStack.push(new Set());
    while (!this.accept('}')) {
      if (this.peek().t === 'eof') this.err(`expected '}' at end of input`);
      body.push(this.stmt());
    }
    this.popShadow();
    return { k: 'block', body, at };
  }
  popShadow() { const s = this.env.shadowStack.pop(); for (const n of s) this.env.shadow.delete(n); }
  stmt() {
    const t = this.peek();
    if (t.t === 'op') {
      if (t.v === '{') return this.block();
      if (t.v === ';') { this.next(); return { k: 'empty', at: t }; }
    }
    if (t.t === 'id') {
      switch (t.v) {
        case 'if': {
          this.next(); this.expect('(');
          const c = this.condExpr();
          this.expect(')');
          const th = this.stmt();
          const el = this.accept('else') ? this.stmt() : null;
          return { k: 'if', c, t: th, f: el, at: t };
        }
        case 'while': { this.next(); this.expect('('); const c = this.condExpr(); this.expect(')'); return { k: 'while', c, body: this.stmt(), at: t }; }
        case 'do': {
          this.next(); const body = this.stmt();
          if (!this.is('while')) this.err(`expected 'while' before ${this.desc(this.peek())}`);
          this.next(); this.expect('('); const c = this.expr(); this.expect(')'); this.expect(';');
          return { k: 'do', body, c, at: t };
        }
        case 'for': return this.forStmt();
        case 'switch': { this.next(); this.expect('('); const e = this.expr(); this.expect(')'); return { k: 'switch', e, body: this.stmt(), at: t }; }
        case 'case': {
          this.next(); const e = this.cond();
          if (this.is('...')) this.err('case ranges are not supported by this simulator');
          this.expect(':');
          return { k: 'case', e, at: t };
        }
        case 'default': this.next(); this.expect(':'); return { k: 'default', at: t };
        case 'break': this.next(); this.expect(';'); return { k: 'break', at: t };
        case 'continue': this.next(); this.expect(';'); return { k: 'continue', at: t };
        case 'return': { this.next(); const e = this.is(';') ? null : (this.is('{') ? this.initList() : this.expr()); this.expect(';'); return { k: 'return', e, at: t }; }
        case 'goto': this.err("'goto' is not supported by this simulator");
        case 'else': this.err(`'else' without a previous 'if'`);
      }
      if (this.peek(1).t === 'op' && this.is(':', 1) && !this.isTypeName(t)) this.err('labels are not supported by this simulator');
    }
    if (this.isDeclStart()) return this.localDecl();
    if (t.t === 'id' && !KEYWORDS.has(t.v) && this.peek(1).t === 'id' && !KEYWORDS.has(this.peek(1).v)) this.unknownType(t);
    const e = this.expr();
    this.expect(';');
    return { k: 'expr', e, at: t };
  }
  unknownType(t) {
    const h = this.env.hidden && this.env.hidden.get(t.v);
    if (h) this.err(`'${t.v}' was not declared in this scope; did you forget '#include <${this.env.headerFileOf ? this.env.headerFileOf(h) : h}>'?`, t);
    this.err(`'${t.v}' was not declared in this scope`, t);
  }
  condExpr() {
    if (this.isDeclStart()) this.err('declarations inside an if/while condition are not supported by this simulator: declare the variable on the line before');
    return this.expr();
  }
  forStmt() {
    const at = this.next();
    this.expect('(');
    this.env.shadowStack.push(new Set());
    let init = null;
    if (this.accept(';')) init = null;
    else if (this.isDeclStart()) {
      const sp = this.specs();
      const d = this.declarator(sp.base);
      if (this.accept(':')) {
        this.declareShadow(d.name);
        const range = this.expr();
        this.expect(')');
        const body = this.stmt();
        this.popShadow();
        return { k: 'rangefor', v: { name: d.name, type: d.type, ref: d.ref, tok: d.tok }, range, body, at };
      }
      init = this.finishDecl(sp, d);
    } else { init = { k: 'expr', e: this.expr(), at }; this.expect(';'); }
    const c = this.is(';') ? null : this.expr();
    this.expect(';');
    const step = this.is(')') ? null : this.expr();
    this.expect(')');
    const body = this.stmt();
    this.popShadow();
    return { k: 'for', init, c, step, body, at };
  }
  declareShadow(name) {
    if (name && this.env.typeNames.has(name)) {
      this.env.shadow.add(name);
      const top = this.env.shadowStack[this.env.shadowStack.length - 1];
      if (top) top.add(name);
    }
  }
  localDecl() {
    const sp = this.specs();
    if (!sp) this.err(`expected primary-expression before ${this.desc(this.peek())}`);
    if (sp.storage.typedef) { this.typedefRest(sp); return { k: 'empty', at: sp.at }; }
    if (this.is(';')) { this.next(); return { k: 'empty', at: sp.at }; }
    const d = this.declarator(sp.base);
    return this.finishDecl(sp, d);
  }
  finishDecl(sp, d) {
    const vars = [];
    for (;;) {
      if (d.type.k === 'func') this.err('local function declarations are not supported by this simulator', d.tok);
      const v = { name: d.name, type: d.type, ref: d.ref, tok: d.tok, storage: sp.storage, attrs: sp.attrs, init: null, ctorArgs: null };
      if (this.accept('=')) v.init = this.is('{') ? this.initList() : this.assign();
      else if (this.is('{')) v.init = this.initList();
      else if (this.is('(')) {
        this.next();
        const args = [];
        if (!this.is(')')) { for (;;) { args.push(this.assign()); if (!this.accept(',')) break; } }
        this.expect(')');
        v.ctorArgs = args;
      }
      this.declareShadow(d.name);
      vars.push(v);
      if (!this.accept(',')) break;
      d = this.declarator(sp.base);
    }
    this.expect(';');
    return { k: 'decl', vars, at: sp.at };
  }
  typedefRest(sp) {
    for (;;) {
      const d = this.declarator(sp.base);
      if (!d.name) this.err('typedef needs a name');
      this.env.typeNames.set(d.name, d.type.k === 'func' ? d.type : alias(d.name, d.type));
      if (!this.accept(',')) break;
    }
    this.expect(';');
  }

  /* ---- top level ---- */
  program() {
    const decls = [];
    while (this.peek().t !== 'eof') {
      if (this.accept(';')) continue;
      const t = this.peek();
      if (t.t === 'id' && (t.v === 'using' || t.v === 'namespace' || t.v === 'template')) this.err(`'${t.v}' is not supported by this simulator`);
      const sp = this.specs();
      if (!sp) {
        if (t.t === 'id') {
          const n = this.peek(1);
          if (n.t === 'op' && n.v === '(') this.err(`ISO C++ forbids declaration of '${t.v}' with no type (did you forget 'void'?)`, t);
          const h = this.env.hidden && this.env.hidden.get(t.v);
          if (h) this.err(`'${t.v}' does not name a type; did you forget '#include <${this.env.headerFileOf ? this.env.headerFileOf(h) : h}>'?`, t);
          this.err(`'${t.v}' does not name a type`, t);
        }
        this.err(`expected unqualified-id before ${this.desc(t)}`, t);
      }
      if (sp.storage.typedef) { this.typedefRest(sp); continue; }
      if (this.accept(';')) continue;
      const d = this.declarator(sp.base);
      if (d.type.k === 'func') {
        if (this.is('{')) {
          this.env.shadowStack.push(new Set());
          for (const p of d.params) this.declareShadow(p.name);
          const body = this.block();
          this.popShadow();
          decls.push({ k: 'func', name: d.name, type: d.type, params: d.params, body, ref: d.ref, storage: sp.storage, attrs: Object.assign({}, sp.attrs), at: d.tok });
          continue;
        }
        decls.push({ k: 'proto', name: d.name, type: d.type, params: d.params, storage: sp.storage, attrs: sp.attrs, at: d.tok });
        while (this.accept(',')) { const d2 = this.declarator(sp.base); decls.push({ k: 'proto', name: d2.name, type: d2.type, params: d2.params || [], storage: sp.storage, at: d2.tok }); }
        this.expect(';');
        continue;
      }
      const decl = this.finishDecl(sp, d);
      for (const v of decl.vars) {
        if (v.type.isConst && v.init && v.init.k !== 'init' && isInt(v.type)) {
          try { this.env.constVals.set(v.name, this.constEval(v.init)); } catch (e) { /* not a constant */ }
        }
      }
      decls.push({ k: 'gvars', vars: decl.vars, at: decl.at });
    }
    return decls;
  }
}

function makeEnv(base) {
  return {
    typeNames: new Map(base ? base.typeNames : []),
    structs: new Map(base ? base.structs : []),
    enumConsts: new Map(base ? base.enumConsts : []),
    constVals: new Map(base ? base.constVals : []),
    shadow: new Set(),
    shadowStack: [],
  };
}
SP.makeEnv = makeEnv;
SP.Parser = Parser;
SP.parseTokens = function (tokens, env) { return new Parser(tokens, env).program(); };
SP.unescapeC = unescape;
})(typeof globalThis !== 'undefined' ? globalThis : this);
