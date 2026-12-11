import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/domain/calc';
import { areaBetween, check, plot, slopeAt, solve } from '../src/domain/mathtools';
import { snapShape } from '../src/domain/shapes';
import type { InkPoint } from '../src/domain/files';

const jitter = (i: number, amp: number) => Math.sin(i * 12.9898) * amp;
const line = (a: [number, number], b: [number, number], n = 30, amp = 0.002): InkPoint[] => Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n + jitter(i, amp), a[1] + ((b[1] - a[1]) * i) / n + jitter(i + 7, amp)]);
const circle = (cx: number, cy: number, r: number, n = 60): InkPoint[] => Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos((i / n) * 6.3) * (1 + jitter(i, 0.02)), cy + r * Math.sin((i / n) * 6.3) * (1 + jitter(i, 0.02))]);
const poly = (c: [number, number][]): InkPoint[] => c.slice(0, -1).flatMap((p, i) => line(p, c[i + 1], 15, 0.003));

describe('variables in the calculator (E14)', () => {
  it('uses x, implicit multiplication, and leaves plain evaluation unchanged', () => {
    expect(evaluate('3x^2 - 2x + 1', { x: 2 })).toBe(9);
    expect(evaluate('x(x+1)', { x: 3 })).toBe(12);
    expect(evaluate('2sin(0) + x', { x: 5 })).toBe(5);
    expect(() => evaluate('2 3')).toThrow();
    expect(() => evaluate('x + 1')).toThrow();
  });
});
describe('maths tools (E14)', () => {
  it('finds all real roots, including a double root, and no roots', () => {
    expect(solve('x^2 - 4', -10, 10).map((r) => Math.round(r * 1e6) / 1e6)).toEqual([-2, 2]);
    expect(solve('x^2 = 0', -3, 3).map((r) => Math.round(r * 1e4) / 1e4)).toEqual([0]);
    expect(solve('x^2 + 1 = 0', -10, 10)).toEqual([]);
    const s = solve('sin(x) = 0.5', 0, 6).map((r) => Math.round(r * 1e4) / 1e4); expect(s).toEqual([0.5236, 2.618]);
    expect(solve('2x + 3 = x - 1', -10, 10).map((r) => Math.round(r * 1e6) / 1e6)).toEqual([-4]);
  });
  it('does not report a pole as a root', () => { expect(solve('1/x', -5, 5)).toEqual([]); });
  it('estimates slopes and areas', () => {
    expect(slopeAt('x^2', 3)).toBeCloseTo(6, 4);
    expect(areaBetween('x^2', 0, 3)).toBeCloseTo(9, 6);
    expect(areaBetween('sin(x)', 0, Math.PI)).toBeCloseTo(2, 6);
  });
  it('plots with a sensible range and rejects bad input', () => {
    const p = plot('x^2', -2, 2); expect(p.ys.length).toBe(401); expect(p.ymin).toBeLessThan(0.01); expect(p.ymax).toBeGreaterThan(3.9);
    const q = plot('1/x', -1, 1); expect(Number.isFinite(q.ymax)).toBe(true);
    expect(() => plot('x^2', 2, -2)).toThrow(); expect(() => plot('sqrt(x)', -5, -1)).toThrow(); expect(() => check('')).toThrow(); expect(() => check('x +')).toThrow(); expect(() => check('y + 1')).toThrow();
  });
});
describe('shape cleaning (E09)', () => {
  it('straightens a line, and leaves a wavy stroke alone', () => {
    expect(snapShape(line([0.1, 0.1], [0.7, 0.4]), 1.6)?.kind).toBe('line');
    const wavy: InkPoint[] = Array.from({ length: 40 }, (_, i) => [0.1 + i * 0.015, 0.4 + 0.08 * Math.sin(i / 3)]);
    expect(snapShape(wavy, 1.6)).toBeNull();
  });
  it('recognises an ellipse, a rectangle and a triangle', () => {
    expect(snapShape(circle(0.5, 0.5, 0.2), 1)?.kind).toBe('ellipse');
    expect(snapShape(poly([[0.2, 0.2], [0.7, 0.2], [0.7, 0.6], [0.2, 0.6], [0.2, 0.2]]), 1.6)?.kind).toBe('rectangle');
    expect(snapShape(poly([[0.5, 0.2], [0.8, 0.7], [0.2, 0.7], [0.5, 0.2]]), 1.6)?.kind).toBe('triangle');
  });
  it('ignores scribbles, dots and open curves', () => {
    expect(snapShape([[0.5, 0.5], [0.5, 0.5]], 1)).toBeNull();
    expect(snapShape(Array.from({ length: 30 }, (_, i) => [0.5 + jitter(i, 0.003), 0.5 + jitter(i + 3, 0.003)] as InkPoint), 1)).toBeNull();
    expect(snapShape(circle(0.5, 0.5, 0.2).slice(0, 35), 1)).toBeNull(); // half a circle
  });
  it('keeps the page proportions: a circle on a wide page stays a circle', () => {
    const s = snapShape(circle(0.5, 0.5, 0.2).map(([x, y]) => [0.5 + (x - 0.5) / 1.6, y] as InkPoint), 1.6);
    expect(s?.kind).toBe('ellipse');
    const xs = s!.points.map((p) => p[0]); const ys = s!.points.map((p) => p[1]);
    expect(((Math.max(...xs) - Math.min(...xs)) * 1.6) / (Math.max(...ys) - Math.min(...ys))).toBeCloseTo(1, 1);
  });
});
