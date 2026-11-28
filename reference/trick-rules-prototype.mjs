// Reference prototype for the trick-rule engine (see PLAN.md, section 5).
//
// Purpose: a small, runnable, exhaustively checked model of the rule table.
// It is NOT app code. Port its behaviour to TypeScript in src/core; do not import it.
// Run:  node reference/trick-rules-prototype.mjs
// Its output (bucket sizes per tag + golden lines) is the acceptance snapshot
// for the TypeScript implementation.

// ---------- expression AST ----------
const N = v => ({ k: 'n', v });
const lift = x => (typeof x === 'number' ? N(x) : x);
const B = (k, l, r) => ({ k, l: lift(l), r: lift(r) });
const add = (l, r) => B('+', l, r);
const sub = (l, r) => B('-', l, r);
const mul = (l, r) => B('*', l, r);
const div = (l, r) => B('/', l, r);
const paren = e => ({ k: 'p', e: lift(e) }); // display-only grouping

// Evaluates an expression. Throws unless every literal and every intermediate
// value is a non-negative integer and every division is exact.
function evaluate(e) {
  if (e.k === 'n') {
    if (!Number.isInteger(e.v) || e.v < 0) throw new Error('bad literal ' + e.v);
    return e.v;
  }
  if (e.k === 'p') return evaluate(e.e);
  const l = evaluate(e.l), r = evaluate(e.r);
  let v;
  if (e.k === '+') v = l + r;
  else if (e.k === '-') v = l - r;
  else if (e.k === '*') v = l * r;
  else {
    if (r === 0 || l % r !== 0) throw new Error('inexact division');
    v = l / r;
  }
  if (!Number.isInteger(v) || v < 0) throw new Error('bad intermediate ' + v);
  return v;
}

const PREC = { '+': 1, '-': 1, '*': 2, '/': 2 };
const SYM = { '+': '+', '-': '−', '*': '×', '/': '÷' };
function render(e, parentPrec = 0, isRight = false) {
  if (e.k === 'n') return String(e.v);
  if (e.k === 'p') return `(${render(e.e)})`;
  const p = PREC[e.k];
  const s = `${render(e.l, p, false)} ${SYM[e.k]} ${render(e.r, p, true)}`;
  return p < parentPrec || (p === parentPrec && isRight) ? `(${s})` : s;
}

// ---------- questions ----------
// A question is identified by its GENERATOR operands {op, a, b}:
//   add: a + b            a, b in 2..100
//   sub: (a + b) − a = b  a, b in 2..100
//   mul: a × b            a in 2..12, b in 2..100
//   div: (a × b) ÷ a = b  a in 2..12, b in 2..100
function present({ op, a, b }) {
  if (op === 'add') return { expr: add(a, b), answer: a + b };
  if (op === 'sub') return { expr: sub(a + b, a), answer: b };
  if (op === 'mul') return { expr: mul(a, b), answer: a * b };
  return { expr: div(a * b, a), answer: b };
}

const u = x => x % 10;      // units digit
const t = x => x - (x % 10); // tens part (47 -> 40, 132 -> 130)

// ---------- rules ----------
// Each rule: id, tag (string or fn), f(...args) -> false | { ops, chain }
//   ops   = number of mental operations (selection key, see PLAN.md 5.3)
//   chain = intermediate expressions only; question and answer are added around it
// Array order = priority (earlier wins ties on ops).
// Rule args: add (a, b) · sub (c, a) with c = minuend · mul (m, n) · div (m, n) with n = quotient
const RULES = {
  add: [
    { id: 'add-round', tag: 'add:round',
      f: (a, b) => (u(a) === 0 || u(b) === 0) && { ops: 1, chain: [] } },
    { id: 'add-no-carry', tag: 'add:no-carry',
      f: (a, b) => u(a) + u(b) < 10 &&
        (a < 10 || b < 10 ? { ops: 1, chain: [] } : { ops: 2, chain: [add(t(a) + t(b), u(a) + u(b))] }) },
    { id: 'add-compensate', tag: 'add:compensate',
      f: (a, b) => {
        if (u(a) + u(b) < 10 || Math.max(u(a), u(b)) < 8) return false;
        const [r, o] = u(b) >= u(a) ? [b, a] : [a, b]; // r = the one rounded up
        const k = 10 - u(r), R = r + k;
        return { ops: 2, chain: [sub(add(o, R), k), sub(o + R, k)] };
      } },
    { id: 'add-split', tag: 'add:carry',
      f: (a, b) => {
        if (u(a) + u(b) < 10) return false;
        const [L, s] = a >= b ? [a, b] : [b, a]; // keep the larger whole, split the smaller
        if (s < 10) { // bridge through ten: 47 + 6 = 50 + 3
          const k = 10 - u(L);
          return { ops: 1, chain: [add(L + k, s - k)] };
        }
        return { ops: 2, chain: [add(add(L, t(s)), u(s)), add(L + t(s), u(s))] };
      } },
  ],
  sub: [
    { id: 'sub-round', tag: 'sub:round',
      f: (c, a) => u(a) === 0 && { ops: 1, chain: [] } },
    { id: 'sub-no-borrow', tag: 'sub:no-borrow',
      f: (c, a) => u(c) >= u(a) &&
        (a < 10 ? { ops: 1, chain: [] } : { ops: 2, chain: [sub(sub(c, t(a)), u(a)), sub(c - t(a), u(a))] }) },
    { id: 'sub-count-up-close', tag: 'sub:count-up', // difference <= 10 across a ten boundary
      f: (c, a) => {
        if (u(c) >= u(a) || c - a > 10) return false;
        const P = t(a) + 10;
        if (c === P) return { ops: 1, chain: [] };
        return { ops: 2, chain: [add(paren(sub(P, a)), paren(sub(c, P))), add(P - a, c - P)] };
      } },
    { id: 'sub-compensate', tag: 'sub:compensate',
      f: (c, a) => {
        if (u(c) >= u(a) || u(a) < 8) return false;
        const k = 10 - u(a), R = a + k;
        return { ops: 2, chain: [add(sub(c, R), k), add(c - R, k)] };
      } },
    { id: 'sub-count-up-100', tag: 'sub:count-up', // minuend >= 100 > subtrahend
      f: (c, a) => {
        if (u(c) >= u(a) || !(a < 100 && c >= 100)) return false;
        if (c === 100) return { ops: 1, chain: [] };
        return { ops: 2, chain: [add(paren(sub(100, a)), paren(sub(c, 100))), add(100 - a, c - 100)] };
      } },
    { id: 'sub-split', tag: 'sub:borrow',
      f: (c, a) => {
        if (u(c) >= u(a)) return false;
        if (a < 10) // bridge down through ten: 83 − 7 = 80 − 4
          return { ops: 1, chain: u(c) === 0 ? [] : [sub(c - u(c), a - u(c))] };
        return { ops: 2, chain: [sub(sub(c, t(a)), u(a)), sub(c - t(a), u(a))] };
      } },
  ],
  mul: [
    { id: 'mul-fact', tag: 'mul:fact',
      f: (m, n) => n <= 12 && { ops: 1, chain: [] } },
    { id: 'mul-tens', tag: 'mul:tens',
      f: (m, n) => (m === 10 || u(n) === 0) &&
        { ops: 1, chain: m === 10 || n === 100 ? [] : [mul(m * (n / 10), 10)] } },
    { id: 'mul-near-round', tag: 'mul:near-round', // n ends in 9, or n = 98
      f: (m, n) => {
        if (!(n > 12 && (u(n) === 9 || n === 98))) return false;
        const k = 10 - u(n), R = n + k;
        return { ops: 2, chain: [sub(m * R, m * k)] };
      } },
    { id: 'mul-x2', tag: 'mul:x2', f: (m, n) => m === 2 && { ops: 1, chain: [] } },
    { id: 'mul-x4', tag: 'mul:x4', f: (m, n) => m === 4 && { ops: 2, chain: [mul(2, 2 * n)] } },
    { id: 'mul-x5', tag: 'mul:x5',
      f: (m, n) => m === 5 && { ops: 2, chain: [n % 2 === 0 ? mul(10, n / 2) : div(10 * n, 2)] } },
    { id: 'mul-x9', tag: 'mul:x9', f: (m, n) => m === 9 && { ops: 2, chain: [sub(10 * n, n)] } },
    { id: 'mul-x11', tag: 'mul:x11', f: (m, n) => m === 11 && { ops: 2, chain: [add(10 * n, n)] } },
    { id: 'mul-x12', tag: 'mul:x12', f: (m, n) => m === 12 && { ops: 3, chain: [add(10 * n, 2 * n)] } },
    { id: 'mul-decomp', tag: (m, n) => 'mul:x' + m, // generic fallback: tens + units
      f: (m, n) => n > 12 && u(n) !== 0 && { ops: 3, chain: [add(m * t(n), m * u(n))] } },
  ],
  div: [
    { id: 'div-fact', tag: 'div:fact',
      f: (m, n) => n <= 12 && { ops: 1, chain: [] } },
    { id: 'div-tens', tag: 'div:tens',
      f: (m, n) => (m === 10 || u(n) === 0) &&
        { ops: 1, chain: m === 10 || n === 100 ? [] : [mul(div((m * n) / 10, m), 10)] } },
    { id: 'div-near-round', tag: 'div:near-round', // quotient ends in 9, or is 98
      f: (m, n) => {
        if (!(n > 12 && (u(n) === 9 || n === 98))) return false;
        const k = 10 - u(n), R = n + k;
        return { ops: 2, chain: [div(sub(m * R, m * k), m), sub(R, k)] };
      } },
    { id: 'div-halve', tag: 'div:d2', f: (m, n) => m === 2 && { ops: 1, chain: [] } },
    { id: 'div-halve2', tag: 'div:d4', f: (m, n) => m === 4 && { ops: 2, chain: [div(2 * n, 2)] } },
    { id: 'div-halve3', tag: 'div:d8', f: (m, n) => m === 8 && { ops: 3, chain: [div(4 * n, 4), div(2 * n, 2)] } },
    { id: 'div-d5', tag: 'div:d5', f: (m, n) => m === 5 && { ops: 2, chain: [div(10 * n, 10)] } },
    { id: 'div-chunk', tag: (m, n) => 'div:d' + m, // generic fallback: division via multiples
      f: (m, n) => n > 12 && u(n) !== 0 &&
        { ops: 3, chain: [div(add(m * t(n), m * u(n)), m), add(t(n), u(n))] } },
  ],
};

// ---------- selection + verification ----------
// Returns every applicable method, best first: fewest ops, then rule priority.
// Every link of every chain is verified to equal the independently computed answer.
function methodsFor(q) {
  const { expr, answer } = present(q);
  const args = q.op === 'add' ? [q.a, q.b] : q.op === 'sub' ? [q.a + q.b, q.a] : [q.a, q.b];
  const out = [];
  RULES[q.op].forEach((rule, priority) => {
    const m = rule.f(...args);
    if (!m) return;
    const chain = [expr, ...m.chain, N(answer)];
    for (const link of chain) {
      if (evaluate(link) !== answer)
        throw new Error(`VERIFY FAIL ${rule.id}: ${render(expr)} -> ${render(link)} != ${answer}`);
    }
    out.push({
      ruleId: rule.id,
      tag: typeof rule.tag === 'function' ? rule.tag(...args) : rule.tag,
      ops: m.ops,
      priority,
      text: chain.map(e => render(e)).join(' = '),
    });
  });
  out.sort((x, y) => x.ops - y.ops || x.priority - y.priority);
  return out;
}

// The app shows exactly one method per question: methodsFor(q)[0].

// ---------- exhaustive snapshot ----------
const all = [];
for (let a = 2; a <= 100; a++) for (let b = 2; b <= 100; b++) all.push({ op: 'add', a, b }, { op: 'sub', a, b });
for (let a = 2; a <= 12; a++) for (let b = 2; b <= 100; b++) all.push({ op: 'mul', a, b }, { op: 'div', a, b });

const perOp = { add: 9801, sub: 9801, mul: 1089, div: 1089 };
const bucket = {}, share = {};
for (const q of all) {
  const ms = methodsFor(q);
  if (ms.length === 0) throw new Error('no method for ' + JSON.stringify(q));
  const tag = ms[0].tag;
  bucket[tag] = (bucket[tag] ?? 0) + 1;
  share[tag] = (share[tag] ?? 0) + 0.25 / perOp[q.op]; // ops are equally likely in a standard round
}
console.log(`questions: ${all.length}   tags: ${Object.keys(bucket).length}`);
console.log('\ntag                bucket   share of a standard round');
for (const tag of Object.keys(bucket).sort())
  console.log(tag.padEnd(18), String(bucket[tag]).padStart(6), ((share[tag] * 100).toFixed(2) + '%').padStart(9));

const GOLDEN = [
  ['add', 47, 30], ['add', 100, 37], ['add', 43, 25], ['add', 71, 54], ['add', 43, 5],
  ['add', 47, 39], ['add', 58, 67], ['add', 88, 99], ['add', 47, 36], ['add', 47, 6], ['add', 9, 47], ['add', 7, 8],
  ['sub', 40, 92], ['sub', 52, 95], ['sub', 47, 40], ['sub', 99, 100],
  ['sub', 78, 5], ['sub', 97, 7], ['sub', 98, 2],
  ['sub', 98, 34], ['sub', 49, 34],
  ['sub', 47, 85], ['sub', 47, 53],
  ['sub', 47, 36], ['sub', 7, 76], ['sub', 7, 73],
  ['mul', 7, 8], ['mul', 12, 12], ['mul', 7, 60], ['mul', 10, 47], ['mul', 6, 100],
  ['mul', 7, 49], ['mul', 6, 98], ['mul', 4, 98], ['mul', 9, 49], ['mul', 2, 49],
  ['mul', 2, 47], ['mul', 4, 47], ['mul', 5, 48], ['mul', 5, 47], ['mul', 9, 78],
  ['mul', 11, 47], ['mul', 12, 47], ['mul', 3, 13], ['mul', 6, 25], ['mul', 7, 46], ['mul', 8, 47],
  ['div', 7, 8], ['div', 7, 60], ['div', 10, 47], ['div', 7, 49], ['div', 7, 98], ['div', 2, 99],
  ['div', 2, 47], ['div', 4, 47], ['div', 8, 47], ['div', 5, 47],
  ['div', 3, 47], ['div', 6, 72], ['div', 7, 13], ['div', 9, 78], ['div', 11, 47], ['div', 12, 78],
];
console.log('\ngolden (tag · ops · chain)');
for (const [op, a, b] of GOLDEN) {
  const best = methodsFor({ op, a, b })[0];
  console.log(`${best.tag.padEnd(15)} ${best.ops}  ${best.text}`);
}
