import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { openRepo } from '../src/data/repo';
import { openDB } from 'idb';
import { versionId } from '../src/domain/versions';

let n = 0;
const v = (noteId: string, savedAt: number, text = 't') => ({ id: versionId(noteId, savedAt), noteId, savedAt, title: 'T', text, doc: { type: 'doc' } });

describe('version storage', () => {
  it('stores, lists newest first, finds the latest, and deletes', async () => {
    const repo = await openRepo(`v-${n++}`);
    await repo.putVersion(v('a', 100)); await repo.putVersion(v('a', 300)); await repo.putVersion(v('b', 200));
    expect((await repo.versionsFor('a')).map((x) => x.savedAt)).toEqual([300, 100]);
    expect(await repo.latestVersionAt('a')).toBe(300);
    expect(await repo.latestVersionAt('zzz')).toBeNull();
    expect((await repo.versionSummary())).toHaveLength(3);
    await repo.deleteVersions([versionId('a', 100)]);
    expect((await repo.versionsFor('a'))).toHaveLength(1);
    await repo.deleteVersionsForNotes(['a']);
    expect((await repo.versionsFor('a'))).toHaveLength(0);
    expect((await repo.versionsFor('b'))).toHaveLength(1);
  });
  it('upgrades a version 1 database without losing notes', async () => {
    const name = `v-${n++}`;
    const old = await openDB(name, 1, { upgrade(db) { db.createObjectStore('notes', { keyPath: 'id' }); db.createObjectStore('notebooks', { keyPath: 'id' }); db.createObjectStore('settings', { keyPath: 'key' }); db.createObjectStore('meta', { keyPath: 'key' }); } });
    await old.put('settings', { key: 'prefs', value: { theme: 'dark' } }); old.close();
    const repo = await openRepo(name);
    expect(await repo.getSetting('prefs', null)).toEqual({ theme: 'dark' });
    await repo.putVersion(v('a', 1));
    expect(await repo.versionsFor('a')).toHaveLength(1);
  });
});

import { schedule } from '../src/domain/srs';
describe('card state storage', () => {
  it('stores states and deletes them per note by id prefix', async () => {
    const repo = await openRepo(`c-${n++}`);
    await repo.putCardStates([schedule('fsrs', null, 3, 1, 'n1:abc:b'), schedule('fsrs', null, 3, 1, 'n1:abc:c1'), schedule('fsrs', null, 3, 1, 'n10:abc:b')]);
    expect(await repo.allCardStates()).toHaveLength(3);
    await repo.deleteCardStatesForNotes(['n1']);
    expect((await repo.allCardStates()).map((s) => s.id)).toEqual(['n10:abc:b']);
  });
});
