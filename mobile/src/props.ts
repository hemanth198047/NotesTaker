/** Note properties on the phone (C10, C11): adding, changing and removing properties, and setting a note's values. Same rules and storage as the web app. */
import type { Note } from '../../src/domain/types';
import { MAX_PROPS, cleanDefs, cleanValue, fieldsOf, withField, rollupValue, showValue, type PropDef, type PropType, type RollupFn } from '../../src/domain/props';
import { newId } from '../../src/domain/ids';

export const newPropId = () => `p${newId().slice(-10)}`;
export type DefsPlan = { ok: true; defs: PropDef[]; def: PropDef; changed: Note[] } | { ok: false; error: string };

export function planAddProp(defs: PropDef[], name: string, type: PropType, options: string[] = [], now = Date.now()): DefsPlan {
  const nm = name.trim().slice(0, 60); if (!nm) return { ok: false, error: 'Give the property a name.' };
  if (defs.some((d) => d.name.toLowerCase() === nm.toLowerCase())) return { ok: false, error: 'Another property already has that name.' };
  if (defs.length >= MAX_PROPS) return { ok: false, error: `You can have up to ${MAX_PROPS} properties.` };
  const [def] = cleanDefs([{ id: newPropId(), name: nm, type, options, updatedAt: now }]); if (!def) return { ok: false, error: type === 'rollup' ? 'Pick a relation, a number property and how to combine them.' : 'That property could not be made.' };
  return { ok: true, defs: [...defs, def], def, changed: [] };
}
/** Rename or change the choices. Values that are no longer a choice are dropped from notes. */
export function planUpdateProp(defs: PropDef[], notes: Note[], id: string, patch: { name?: string; options?: string[] }, now = Date.now()): DefsPlan {
  const cur = defs.find((d) => d.id === id); if (!cur) return { ok: false, error: 'That property is gone.' };
  if (patch.name !== undefined && defs.some((d) => d.id !== id && d.name.toLowerCase() === patch.name!.trim().toLowerCase())) return { ok: false, error: 'Another property already has that name.' };
  const [next] = cleanDefs([{ ...cur, ...patch, updatedAt: now }]); if (!next) return { ok: false, error: 'That change is not allowed.' };
  const changed: Note[] = [];
  if (patch.options) for (const n of notes) { const v = fieldsOf(n)[id]; if (v !== undefined && cleanValue(next, v) === undefined) changed.push({ ...n, properties: withField(n, next, undefined), updatedAt: now }); }
  return { ok: true, defs: defs.map((d) => (d.id === id ? next : d)), def: next, changed };
}
/** Removing a property also removes its values, and any rollup that depended on it. */
export function planDeleteProp(defs: PropDef[], notes: Note[], id: string, now = Date.now()): DefsPlan {
  const cur = defs.find((d) => d.id === id); if (!cur) return { ok: false, error: 'That property is gone.' };
  const gone = new Set([id, ...defs.filter((d) => d.type === 'rollup' && (d.options[0] === id || d.options[1] === id)).map((d) => d.id)]);
  const changed: Note[] = [];
  for (const n of notes) { const f = { ...fieldsOf(n) }; let hit = false; for (const g of gone) if (g in f) { delete f[g]; hit = true; } if (!hit) continue; const props = { ...n.properties }; if (Object.keys(f).length) props.fields = f; else delete props.fields; changed.push({ ...n, properties: props, updatedAt: now }); }
  return { ok: true, defs: defs.filter((d) => !gone.has(d.id)), def: cur, changed };
}
export function setField(n: Note, def: PropDef, value: unknown, now = Date.now()): Note | null {
  const props = withField(n, def, value); return JSON.stringify(props) === JSON.stringify(n.properties) ? null : { ...n, properties: props, updatedAt: now };
}
/** A rollup's configuration: which relation, which number property, how to combine. */
export const rollupOptions = (relId: string, targetId: string, fn: RollupFn) => [relId, targetId, fn];
export function describeValue(def: PropDef, n: Note, notes: Note[], defs: PropDef[]): string {
  if (def.type === 'rollup') { const map = Object.fromEntries(notes.map((x) => [x.id, x])); const v = rollupValue(def, n, map, defs); return v === undefined ? '—' : String(v); }
  const v = fieldsOf(n)[def.id]; if (def.type === 'relation' && Array.isArray(v)) return v.map((i) => notes.find((x) => x.id === i)?.title || 'Untitled').join(', ') || '—';
  return showValue(v) || '—';
}
/** Today in the date format notes use. */
export const todayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
