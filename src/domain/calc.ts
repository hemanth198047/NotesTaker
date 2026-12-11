/** A small, safe calculator for "math notes". It parses text itself and never calls eval or Function. */

export class CalcError extends Error {}

const FUNCS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt, abs: Math.abs, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  ln: Math.log, log: Math.log10, exp: Math.exp, round: Math.round, floor: Math.floor, ceil: Math.ceil,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };
const MAX_LEN = 200;

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/π/g, ' pi ').replace(/√/g, ' sqrt ');
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
    if (num && /[\d.]/.test(c)) {
      // "2e" followed by a letter is not scientific notation, so only accept the exponent when digits follow.
      out.push({ t: 'num', v: Number(num[0]) }); i += num[0].length; continue;
    }
    const id = /^[a-z]+/i.exec(s.slice(i));
    if (id) { out.push({ t: 'id', v: id[0].toLowerCase() }); i += id[0].length; continue; }
    if ('+-*/^%(),'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    throw new CalcError(`Unexpected "${c}"`);
  }
  return out;
}

/** Evaluates an arithmetic expression. Throws CalcError when it is not a complete, finite calculation. */
export function evaluate(src: string, vars?: Record<string, number>): number {
  if (src.length > MAX_LEN) throw new CalcError('Too long');
  const toks = tokenize(src);
  if (!toks.length) throw new CalcError('Empty');
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => { const t = toks[p]; return t?.t === 'op' && t.v === v; };
  const expect = (v: string) => { if (!isOp(v)) throw new CalcError(`Expected ${v}`); p++; };

  // expr := term (('+'|'-') term)*   term := unary (('*'|'/'|'%'|implicit) unary)*
  const expr = (): number => {
    let v = term();
    while (isOp('+') || isOp('-')) { const op = (toks[p++] as { v: string }).v; const r = term(); v = op === '+' ? v + r : v - r; }
    return v;
  };
  const term = (): number => {
    let v = unary();
    for (;;) {
      if (isOp('*')) { p++; v *= unary(); }
      else if (isOp('/')) { p++; const r = unary(); if (r === 0) throw new CalcError('Divide by zero'); v /= r; }
      else if (vars && (peek()?.t === 'num' || peek()?.t === 'id' || isOp('('))) { v *= unary(); } // 2x, x(x+1), 3sin(x): only when variables are in use
      else if (isOp('%')) {
        p++;
        // "50 % 8" is a remainder when a number follows, otherwise "50%" means a percentage.
        const n = peek();
        if (n && (n.t === 'num' || (n.t === 'op' && n.v === '(') || n.t === 'id')) { const r = unary(); if (r === 0) throw new CalcError('Divide by zero'); v %= r; }
        else v /= 100;
      } else break;
    }
    return v;
  };
  const unary = (): number => {
    if (isOp('-')) { p++; return -unary(); }
    if (isOp('+')) { p++; return unary(); }
    return power();
  };
  const power = (): number => {
    const base = primary();
    if (isOp('^')) { p++; return Math.pow(base, unary()); } // right associative, and 2^-1 works
    return base;
  };
  const primary = (): number => {
    const t = toks[p];
    if (!t) throw new CalcError('Unfinished');
    if (t.t === 'num') { p++; return t.v; }
    if (t.t === 'op' && t.v === '(') { p++; const v = expr(); expect(')'); return v; }
    if (t.t === 'id') {
      p++;
      if (vars && Object.prototype.hasOwnProperty.call(vars, t.v)) return vars[t.v];
      if (t.v in CONSTS) return CONSTS[t.v];
      const f = FUNCS[t.v];
      if (!f) throw new CalcError(`Unknown name "${t.v}"`);
      if (isOp('(')) { p++; const v = expr(); expect(')'); return f(v); }
      return f(unary());
    }
    throw new CalcError(`Unexpected "${(t as { v: string }).v}"`);
  };
  const v = expr();
  if (p < toks.length) throw new CalcError('Unexpected input');
  if (!Number.isFinite(v)) throw new CalcError('Not a finite number');
  return v;
}

/** Up to 10 significant digits, no floating point noise (0.1+0.2 shows 0.3), plain digits for ordinary sizes. */
export function formatResult(v: number): string {
  if (Object.is(v, -0)) return '0';
  const r = Number(v.toPrecision(10));
  if (Math.abs(r) >= 1e15 || (r !== 0 && Math.abs(r) < 1e-9)) return r.toExponential().replace('e+', 'e');
  return String(r);
}

const EXPR_CHARS = /[\d.+\-*/^%()×÷−πa-z,\s√]/i;

/**
 * Finds the calculation at the end of `before` (the text just before a typed "="). Returns the expression and its result,
 * or null when the end of the text is not a calculation. The longest tail that is a valid expression wins, but it must contain
 * an operator, a function or a bracket, so a bare "2024=" is left alone.
 */
export function calcAtEnd(before: string): { expr: string; result: string; start: number } | null {
  let from = before.length;
  while (from > 0 && EXPR_CHARS.test(before[from - 1])) from--;
  const tail = before.slice(from);
  // Try progressively shorter tails so "Total: 2+3" finds "2+3".
  for (let i = 0; i < tail.length; i++) {
    const cand = tail.slice(i);
    const trimmed = cand.trim();
    if (!trimmed || !/[\d)πe]$/i.test(trimmed) && !/%$/.test(trimmed)) continue;
    if (!/\d|pi|π/i.test(trimmed)) continue;
    if (!/[-+*/^%()×÷−√]|\b(sqrt|abs|sin|cos|tan|asin|acos|atan|ln|log|exp|round|floor|ceil)\b/i.test(trimmed)) continue;
    if (/^[a-z]/i.test(trimmed) && !/^(sqrt|abs|sin|cos|tan|asin|acos|atan|ln|log|exp|round|floor|ceil|pi|e)\b/i.test(trimmed)) continue;
    try {
      const v = evaluate(trimmed);
      return { expr: trimmed, result: formatResult(v), start: from + i + (cand.length - cand.trimStart().length) };
    } catch { /* try a shorter tail */ }
  }
  return null;
}
