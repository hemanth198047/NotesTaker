import type { Note } from './types';

/** Typed note metadata (C10). Definitions are vault-wide; each note stores values under `properties.fields`, separate from system keys. */
export type PropType = 'text' | 'number' | 'date' | 'checkbox' | 'select' | 'multi' | 'url';
export const PROP_TYPES: { type: PropType; label: string }[] = [
  { type: 'text', label: 'Text' }, { type: 'number', label: 'Number' }, { type: 'date', label: 'Date' }, { type: 'checkbox', label: 'Checkbox' },
  { type: 'select', label: 'Choice' }, { type: 'multi', label: 'Several choices' }, { type: 'url', label: 'Web link' },
];
export type PropValue = string | number | boolean | string[];
export interface PropDef { id: string; name: string; type: PropType; options: string[]; updatedAt: number }
export const MAX_PROPS = 60;
export const MAX_OPTIONS = 40;
const ID_RE = /^[0-9A-Za-z_-]{3,40}$/;

const trim = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export function cleanDefs(raw: unknown): PropDef[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>(); const names = new Set<string>(); const out: PropDef[] = [];
  for (const r of raw as Partial<PropDef>[]) {
    if (out.length >= MAX_PROPS || !r || typeof r.id !== 'string' || !ID_RE.test(r.id) || ids.has(r.id)) continue;
    const name = trim(r.name, 60); if (!name || names.has(name.toLowerCase())) continue;
    const type = PROP_TYPES.some((t) => t.type === r.type) ? (r.type as PropType) : 'text';
    const options = type === 'select' || type === 'multi' ? [...new Set((Array.isArray(r.options) ? r.options : []).map((o) => trim(o, 60)).filter(Boolean))].slice(0, MAX_OPTIONS) : [];
    ids.add(r.id); names.add(name.toLowerCase());
    out.push({ id: r.id, name, type, options, updatedAt: Number(r.updatedAt) || 0 });
  }
  return out;
}

/** A value that is valid for the definition, or undefined (meaning: no value). */
export function cleanValue(def: PropDef, v: unknown): PropValue | undefined {
  switch (def.type) {
    case 'text': { const s = typeof v === 'string' ? v.slice(0, 2000) : ''; return s ? s : undefined; }
    case 'number': { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return Number.isFinite(n) ? n : undefined; }
    case 'date': return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : undefined;
    case 'checkbox': return typeof v === 'boolean' ? v : undefined;
    case 'select': return typeof v === 'string' && v && def.options.includes(v) ? v : undefined;
    case 'multi': { const a = Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && def.options.includes(x)))] : []; return a.length ? a : undefined; }
    case 'url': { const s = typeof v === 'string' ? v.trim().slice(0, 500) : ''; return /^https?:\/\/\S+$/i.test(s) ? s : undefined; }
  }
}

/** The note's values, kept only for known properties and valid for their type. */
export function cleanFields(defs: PropDef[], raw: unknown): Record<string, PropValue> {
  const out: Record<string, PropValue> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const d of defs) { const v = cleanValue(d, (raw as Record<string, unknown>)[d.id]); if (v !== undefined) out[d.id] = v; }
  return out;
}

export const fieldsOf = (n: Pick<Note, 'properties'>): Record<string, PropValue> => {
  const f = n.properties?.fields; return f && typeof f === 'object' ? (f as Record<string, PropValue>) : {};
};

export function withField(n: Pick<Note, 'properties'>, def: PropDef, value: unknown): Record<string, unknown> {
  const fields = { ...fieldsOf(n) }; const v = cleanValue(def, value);
  if (v === undefined) delete fields[def.id]; else fields[def.id] = v;
  const next = { ...n.properties }; if (Object.keys(fields).length) next.fields = fields; else delete next.fields;
  return next;
}

export const showValue = (v: PropValue | undefined): string => (v === undefined ? '' : Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v));

/** Order for sorting a column: empty values last, numbers and dates by value, the rest by text. */
export function compareValues(def: PropDef, a: PropValue | undefined, b: PropValue | undefined): number {
  if (a === undefined && b === undefined) return 0; if (a === undefined) return 1; if (b === undefined) return -1;
  if (def.type === 'number') return (a as number) - (b as number);
  if (def.type === 'checkbox') return Number(a) - Number(b);
  return showValue(a).localeCompare(showValue(b), undefined, { sensitivity: 'base', numeric: true });
}

export function columnType(def: PropDef): string { return PROP_TYPES.find((t) => t.type === def.type)?.label ?? 'Text'; }

/** Property filter used by tables, boards and embedded queries: `name` (has a value), `name=value`, `name!=value`, `name>n`, `name<n`, `name~text`. */
export interface PropFilter { def: PropDef; op: '' | '=' | '!=' | '>' | '<' | '~'; value: string }
export function parseFilter(token: string, defs: PropDef[]): PropFilter | null {
  const t = token.trim();
  const m = /^([^=!<>~]+?)(!=|=|>|<|~)(.*)$/.exec(t) ?? /^([^=!<>~]+)()()$/.exec(t); if (!m) return null;
  const def = defs.find((d) => d.name.toLowerCase() === m[1].trim().toLowerCase()); if (!def) return null;
  return { def, op: (m[2] ?? '') as PropFilter['op'], value: (m[3] ?? '').trim() };
}
export function matchFilter(f: PropFilter, v: PropValue | undefined): boolean {
  if (f.op === '') return v !== undefined && v !== false;
  const text = showValue(v).toLowerCase(); const want = f.value.toLowerCase();
  const list = Array.isArray(v) ? v.map((x) => x.toLowerCase()) : [text];
  switch (f.op) {
    case '=': return f.def.type === 'checkbox' ? (v === true) === ['yes', 'true', '1'].includes(want) : f.def.type === 'number' ? Number(v) === Number(f.value) : list.includes(want);
    case '!=': return !matchFilter({ ...f, op: '=' }, v);
    case '>': return f.def.type === 'number' ? typeof v === 'number' && v > Number(f.value) : v !== undefined && text > want;
    case '<': return f.def.type === 'number' ? typeof v === 'number' && v < Number(f.value) : v !== undefined && text < want;
    case '~': return text.includes(want);
  }
}

/** Splits "status=Done due<2026-12-31 \"to do\" exam" into property filters and plain words. Tokens that do not name a property stay words. */
export function parseFilterText(text: string, defs: PropDef[]): { filters: PropFilter[]; words: string[] } {
  const tokens = [...text.matchAll(/(?:[^\s"]+|"[^"]*")+/g)].map((m) => m[0].replace(/"/g, ''));
  const filters: PropFilter[] = []; const words: string[] = [];
  for (const t of tokens) { const f = /[=!<>~]/.test(t) ? parseFilter(t, defs) : (defs.find((d) => d.name.toLowerCase() === t.toLowerCase()) ? parseFilter(t, defs) : null); if (f) filters.push(f); else words.push(t.toLowerCase()); }
  return { filters, words };
}

/** Notes (already limited to the right ones) that satisfy the filters and words, in the requested order. */
export function runTable(notes: Note[], defs: PropDef[], opts: { filter: string; sortBy: string; sortDir: 'asc' | 'desc' }): Note[] {
  const { filters, words } = parseFilterText(opts.filter, defs);
  const rows = notes.filter((n) => {
    const f = fieldsOf(n);
    if (!filters.every((x) => matchFilter(x, f[x.def.id]))) return false;
    const hay = `${n.title} ${n.text}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const def = defs.find((d) => d.id === opts.sortBy); const dir = opts.sortDir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    let c = 0;
    if (def) { const av = fieldsOf(a)[def.id]; const bv = fieldsOf(b)[def.id]; if (av === undefined || bv === undefined) return compareValues(def, av, bv); c = compareValues(def, av, bv); }
    else if (opts.sortBy === 'title') c = (a.title || 'Untitled').localeCompare(b.title || 'Untitled', undefined, { sensitivity: 'base', numeric: true });
    else if (opts.sortBy === 'created') c = a.createdAt - b.createdAt; else c = a.updatedAt - b.updatedAt;
    return c * dir || a.id.localeCompare(b.id);
  });
  return rows;
}
