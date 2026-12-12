import { describe, expect, it } from 'vitest';
import { createNote } from '../src/domain/notes';
import { fieldsOf } from '../src/domain/props';
import { planAddProp, planUpdateProp, planDeleteProp, setField, describeValue, rollupOptions, todayKey } from '../mobile/src/props';

const mk = (title: string) => createNote({ deviceId: 'd', title });
describe('phone properties', () => {
  it('adds properties, refusing blank or duplicate names and bad rollups', () => {
    const a = planAddProp([], 'Status', 'select', ['Todo', 'Doing']); if (!a.ok) throw new Error(a.error);
    expect(planAddProp(a.defs, ' status ', 'text').ok).toBe(false); expect(planAddProp([], '  ', 'text').ok).toBe(false); expect(planAddProp([], 'R', 'rollup', ['x']).ok).toBe(false);
  });
  it('sets values by type and ignores values that do not fit', () => {
    const a = planAddProp([], 'Status', 'select', ['Todo', 'Doing']); if (!a.ok) throw 1; const n = mk('N');
    const s = setField(n, a.def, 'Doing'); expect(fieldsOf(s!)[a.def.id]).toBe('Doing'); expect(setField(n, a.def, 'Nope')).toBeNull(); expect(setField(s!, a.def, 'Doing')).toBeNull();
    expect(fieldsOf(setField(s!, a.def, undefined)!)[a.def.id]).toBeUndefined();
  });
  it('dropping a choice clears it from notes that used it', () => {
    const a = planAddProp([], 'Status', 'select', ['Todo', 'Doing']); if (!a.ok) throw 1; const n = setField(mk('N'), a.def, 'Doing')!; const m = setField(mk('M'), a.def, 'Todo')!;
    const u = planUpdateProp(a.defs, [n, m], a.def.id, { options: ['Todo'] }); if (!u.ok) throw 2; expect(u.changed.map((x) => x.id)).toEqual([n.id]); expect(fieldsOf(u.changed[0])[a.def.id]).toBeUndefined();
    expect(planUpdateProp(a.defs, [], a.def.id, { name: 'Status' }).ok).toBe(true);
  });
  it('relations and rollups add up numbers on related notes', () => {
    const num = planAddProp([], 'Hours', 'number'); if (!num.ok) throw 1; const rel = planAddProp(num.defs, 'Tasks', 'relation'); if (!rel.ok) throw 1;
    const roll = planAddProp(rel.defs, 'Total hours', 'rollup', rollupOptions(rel.def.id, num.def.id, 'sum')); if (!roll.ok) throw new Error(roll.error);
    const t1 = setField(mk('T1'), num.def, 3)!, t2 = setField(mk('T2'), num.def, 4.5)!; const proj = setField(mk('Project'), rel.def, [t1.id, t2.id])!;
    expect(describeValue(roll.def, proj, [t1, t2, proj], roll.defs)).toBe('7.5'); expect(describeValue(rel.def, proj, [t1, t2, proj], roll.defs)).toBe('T1, T2'); expect(describeValue(num.def, mk('x'), [], roll.defs)).toBe('—');
  });
  it('deleting a property removes its values and rollups that used it', () => {
    const num = planAddProp([], 'Hours', 'number'); if (!num.ok) throw 1; const rel = planAddProp(num.defs, 'Tasks', 'relation'); if (!rel.ok) throw 1;
    const roll = planAddProp(rel.defs, 'Total', 'rollup', rollupOptions(rel.def.id, num.def.id, 'sum')); if (!roll.ok) throw 1; const n = setField(mk('T'), num.def, 2)!;
    const d = planDeleteProp(roll.defs, [n], num.def.id); if (!d.ok) throw 2; expect(d.defs.map((x) => x.name)).toEqual(['Tasks']); expect(fieldsOf(d.changed[0])[num.def.id]).toBeUndefined();
  });
  it('formats today as a date key', () => { expect(todayKey(new Date(2026, 11, 5))).toBe('2026-12-05'); });
});
