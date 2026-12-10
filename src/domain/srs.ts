/** Spaced repetition schedulers. Pure functions: the same state, grade and time always give the same result. */
export type Grade = 1 | 2 | 3 | 4; // again, hard, good, easy
export type Algo = 'fsrs' | 'sm2';

export interface CardState {
  id: string;
  algo: Algo;
  /** When the card is next due, in ms. */
  due: number;
  last: number;
  reps: number;
  lapses: number;
  /** Days until the next review (0 = again soon). */
  interval: number;
  stability: number;
  difficulty: number;
  ease: number;
}

export const DAY = 86_400_000;
const MIN = 60_000;
export const AGAIN_DELAY = 10 * MIN;

/* ---- FSRS (v4.5 default weights, published by the open-source FSRS project) ---- */
export const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
const DECAY = -0.5;
const FACTOR = 19 / 81;
const clampD = (d: number) => Math.min(10, Math.max(1, d));

/** Chance of recalling the card `t` days after the last review. */
export const retrievability = (t: number, s: number) => Math.pow(1 + (FACTOR * t) / s, DECAY);
export const fsrsInterval = (s: number, retention: number) => Math.max(1, Math.round((s / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1)));

function fsrsNext(prev: CardState | null, g: Grade, now: number, retention: number, id: string): CardState {
  if (!prev || prev.reps === 0) {
    const s = W[g - 1];
    const d = clampD(W[4] - (g - 3) * W[5]);
    const again = g === 1;
    const interval = again ? 0 : fsrsInterval(s, retention);
    return { id, algo: 'fsrs', due: again ? now + AGAIN_DELAY : now + interval * DAY, last: now, reps: 1, lapses: again ? 1 : 0, interval, stability: s, difficulty: d, ease: 2.5 };
  }
  const t = Math.max(0, (now - prev.last) / DAY);
  const r = retrievability(t, prev.stability);
  const d = clampD(W[7] * W[4] + (1 - W[7]) * (prev.difficulty - W[6] * (g - 3)));
  let s: number;
  if (g === 1) {
    s = Math.min(prev.stability, W[11] * Math.pow(prev.difficulty, -W[12]) * (Math.pow(prev.stability + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
    s = Math.max(0.1, s);
    return { ...prev, algo: 'fsrs', due: now + AGAIN_DELAY, last: now, reps: prev.reps + 1, lapses: prev.lapses + 1, interval: 0, stability: s, difficulty: d };
  }
  const hard = g === 2 ? W[15] : 1;
  const easy = g === 4 ? W[16] : 1;
  s = prev.stability * (1 + Math.exp(W[8]) * (11 - prev.difficulty) * Math.pow(prev.stability, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy);
  const interval = fsrsInterval(s, retention);
  return { ...prev, algo: 'fsrs', due: now + interval * DAY, last: now, reps: prev.reps + 1, interval, stability: s, difficulty: d };
}

/* ---- SM-2 ---- */
function sm2Next(prev: CardState | null, g: Grade, now: number, id: string): CardState {
  const base: CardState = prev && prev.reps > 0 ? prev : { id, algo: 'sm2', due: now, last: now, reps: 0, lapses: 0, interval: 0, stability: 1, difficulty: 5, ease: 2.5 };
  if (g === 1) return { ...base, algo: 'sm2', due: now + AGAIN_DELAY, last: now, reps: base.reps + 1, lapses: base.lapses + (base.reps > 0 ? 1 : 0), interval: 0, ease: Math.max(1.3, base.ease - 0.2) };
  const known = base.reps > 0 && base.interval > 0;
  let interval: number;
  let ease = base.ease;
  if (!known) interval = g === 2 ? 1 : g === 3 ? 1 : 4;
  else if (g === 2) { interval = Math.max(1, Math.round(base.interval * 1.2)); ease = Math.max(1.3, ease - 0.15); }
  else if (g === 3) interval = base.interval === 1 ? 6 : Math.max(base.interval + 1, Math.round(base.interval * ease));
  else { interval = Math.max(base.interval + 1, Math.round(base.interval * ease * 1.3)); ease += 0.15; }
  return { ...base, algo: 'sm2', due: now + interval * DAY, last: now, reps: base.reps + 1, interval, ease };
}

/** Moves a card's history between algorithms so changing the setting does not reset study progress. */
export function convertState(s: CardState, algo: Algo): CardState {
  if (s.algo === algo) return s;
  if (algo === 'fsrs') return { ...s, algo, stability: Math.max(0.5, s.interval || 1), difficulty: clampD(11 - s.ease * 2) };
  return { ...s, algo, interval: Math.round(s.interval || s.stability), ease: Math.min(3, Math.max(1.3, 2.5 + (5 - s.difficulty) * 0.1)) };
}

export function schedule(algo: Algo, prev: CardState | null, g: Grade, now: number, id: string, retention = 0.9): CardState {
  const p = prev ? convertState(prev, algo) : null;
  return algo === 'fsrs' ? fsrsNext(p, g, now, retention, id) : sm2Next(p, g, now, id);
}

export function formatInterval(ms: number): string {
  if (ms < 60 * MIN) return `${Math.max(1, Math.round(ms / MIN))}m`;
  if (ms < DAY) return `${Math.round(ms / (60 * MIN))}h`;
  const d = Math.round(ms / DAY);
  if (d < 30) return `${d}d`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${(d / 365).toFixed(1).replace(/\.0$/, '')}y`;
}

/** The label shown under each answer button, such as "10m", "1d", "4d", "14d". */
export function previewLabels(algo: Algo, prev: CardState | null, now: number, id: string, retention = 0.9): Record<Grade, string> {
  const out = {} as Record<Grade, string>;
  for (const g of [1, 2, 3, 4] as Grade[]) out[g] = formatInterval(schedule(algo, prev, g, now, id, retention).due - now);
  return out;
}

export function cleanCardStates(raw: unknown): CardState[] {
  if (!Array.isArray(raw)) return [];
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const seen = new Set<string>();
  const out: CardState[] = [];
  for (const r of raw as Partial<CardState>[]) {
    if (!r || typeof r.id !== 'string' || !r.id || r.id.length > 200 || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({
      id: r.id, algo: r.algo === 'sm2' ? 'sm2' : 'fsrs', due: num(r.due, 0), last: num(r.last, 0), reps: Math.max(0, Math.round(num(r.reps, 0))), lapses: Math.max(0, Math.round(num(r.lapses, 0))),
      interval: Math.max(0, num(r.interval, 0)), stability: Math.max(0.1, num(r.stability, 1)), difficulty: clampD(num(r.difficulty, 5)), ease: Math.min(4, Math.max(1.3, num(r.ease, 2.5))),
    });
  }
  return out;
}

/** Cards to study now: everything due, oldest first, then new cards up to today's allowance. */
export function buildQueue<T extends { id: string }>(cards: T[], states: Record<string, CardState | undefined>, now: number, newAllowed: number): { due: T[]; fresh: T[] } {
  const due: T[] = []; const fresh: T[] = [];
  for (const c of cards) {
    const s = states[c.id];
    if (!s || s.reps === 0) fresh.push(c);
    else if (s.due <= now) due.push(c);
  }
  due.sort((a, b) => states[a.id]!.due - states[b.id]!.due);
  return { due, fresh: fresh.slice(0, Math.max(0, newAllowed)) };
}
