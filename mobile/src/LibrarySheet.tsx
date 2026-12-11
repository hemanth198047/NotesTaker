import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { NOTEBOOK_HUES } from '../../src/brand';
import { buildNotebookTree, MAX_NOTEBOOK_DEPTH, type NotebookNode } from '../../src/domain/notebooks';
import { buildTagTree, type TagNode } from '../../src/domain/tags';
import type { Note, Notebook } from '../../src/domain/types';
import type { SavedQuery } from '../../src/domain/queries';
import type { Filter } from './library';
import { THEME, IS_DARK } from './theme';
import { Ask, Btn, Confirm, H, Row, Sheet } from './ui';

export interface LibraryActions {
  saveNotebook(existing: Notebook | null, name: string, hue: number, parentId?: string | null): Promise<string | null>; // returns an error message or null
  deleteNotebook(id: string): Promise<string | null>;
  renameTag(from: string, to: string): Promise<void>; removeTag(path: string): Promise<void>;
}
type Dlg = { k: 'newNb'; parent: string | null } | { k: 'renameNb'; nb: Notebook } | { k: 'hue'; nb: Notebook } | { k: 'delNb'; nb: Notebook } | { k: 'renameTag'; tag: TagNode } | { k: 'delTag'; tag: TagNode } | null;
const hueColour = (h: number) => (NOTEBOOK_HUES[h % NOTEBOOK_HUES.length]?.[IS_DARK ? 'dark' : 'light'] ?? THEME.accent);

/** Where notes live: system lists, smart folders, the notebook tree and the tag tree, with the management actions for notebooks and tags. */
export function LibrarySheet({ notes, notebooks, saved, filter, onPick, onClose, actions }: { notes: Note[]; notebooks: Notebook[]; saved: SavedQuery[]; filter: Filter; onPick: (f: Filter) => void; onClose: () => void; actions: LibraryActions }) {
  const [dlg, setDlg] = useState<Dlg>(null); const [err, setErr] = useState(''); const [open, setOpen] = useState<Record<string, boolean>>({});
  const live = useMemo(() => notes.filter((n) => n.state === 'active'), [notes]);
  const tree = useMemo(() => buildNotebookTree(notebooks), [notebooks]); const tags = useMemo(() => buildTagTree(live), [live]);
  const inside = (id: string) => { const ids = new Set([id]); let grew = true; while (grew) { grew = false; for (const b of notebooks) if (b.parentId && ids.has(b.parentId) && !ids.has(b.id)) { ids.add(b.id); grew = true; } } return live.filter((n) => n.notebookId && ids.has(n.notebookId)).length; };
  const same = (f: Filter) => JSON.stringify(f) === JSON.stringify(filter);
  const pick = (f: Filter) => { onPick(f); onClose(); };
  const run = async (p: Promise<string | null>) => { const e = await p; setErr(e ?? ''); if (!e) setDlg(null); };
  const sys: [Filter, string, number][] = [[{ kind: 'all' }, 'All notes', live.length], [{ kind: 'favorites' }, 'Favorites', live.filter((n) => n.favorite).length], [{ kind: 'archive' }, 'Archive', notes.filter((n) => n.state === 'archived').length], [{ kind: 'trash' }, 'Trash', notes.filter((n) => n.state === 'trashed').length]];

  const nbRow = (x: NotebookNode): React.ReactNode => <View key={x.notebook.id}>
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: x.depth * 16 }}>
      <View style={{ flex: 1 }}><Row label={`${x.notebook.name}, ${inside(x.notebook.id)} notes`} selected={same({ kind: 'notebook', id: x.notebook.id })} onPress={() => pick({ kind: 'notebook', id: x.notebook.id })}>
        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: hueColour(x.notebook.hue) }} /><Text style={{ color: THEME.ink, fontSize: 16, flex: 1 }}>{x.notebook.emoji ? `${x.notebook.emoji} ` : ''}{x.notebook.name}</Text><Text style={{ color: THEME.muted }}>{inside(x.notebook.id)}</Text></Row></View>
      <Btn small kind="quiet" label={open[x.notebook.id] ? `Hide actions for ${x.notebook.name}` : `Actions for ${x.notebook.name}`} onPress={() => setOpen({ ...open, [x.notebook.id]: !open[x.notebook.id] })} />
    </View>
    {open[x.notebook.id] && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingLeft: x.depth * 16 + 22, paddingVertical: 6 }}>
      <Btn small kind="quiet" label="Rename" onPress={() => setDlg({ k: 'renameNb', nb: x.notebook })} /><Btn small kind="quiet" label="Colour" onPress={() => setDlg({ k: 'hue', nb: x.notebook })} />
      {x.depth + 1 < MAX_NOTEBOOK_DEPTH && <Btn small kind="quiet" label="New sub-notebook" onPress={() => setDlg({ k: 'newNb', parent: x.notebook.id })} />}<Btn small kind="danger" label="Delete" onPress={() => setDlg({ k: 'delNb', nb: x.notebook })} /></View>}
    {x.children.map(nbRow)}</View>;
  const tagRow = (t: TagNode, depth = 0): React.ReactNode => <View key={t.path}>
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: depth * 16 }}>
      <View style={{ flex: 1 }}><Row label={`Tag ${t.path}, ${t.count} notes`} selected={same({ kind: 'tag', path: t.path })} onPress={() => pick({ kind: 'tag', path: t.path })}><Text style={{ color: THEME.accent }}>#</Text><Text style={{ color: THEME.ink, fontSize: 16, flex: 1 }}>{t.name}</Text><Text style={{ color: THEME.muted }}>{t.count}</Text></Row></View>
      <Btn small kind="quiet" label={`Actions for tag ${t.path}`} onPress={() => setOpen({ ...open, [`t:${t.path}`]: !open[`t:${t.path}`] })} /></View>
    {open[`t:${t.path}`] && <View style={{ flexDirection: 'row', gap: 8, paddingLeft: depth * 16 + 22, paddingVertical: 6 }}><Btn small kind="quiet" label="Rename or move" onPress={() => setDlg({ k: 'renameTag', tag: t })} /><Btn small kind="danger" label="Remove tag" onPress={() => setDlg({ k: 'delTag', tag: t })} /></View>}
    {t.children.map((c) => tagRow(c, depth + 1))}</View>;

  return <Sheet title="Library" onClose={onClose}>
    {err ? <Text accessibilityRole="alert" style={{ color: THEME.danger, marginBottom: 8 }}>{err}</Text> : null}
    {sys.map(([f, name, n]) => <Row key={name} label={`${name}, ${n} notes`} selected={same(f)} onPress={() => pick(f)}><Text style={{ color: THEME.ink, fontSize: 16, flex: 1 }}>{name}</Text><Text style={{ color: THEME.muted }}>{n}</Text></Row>)}
    {saved.length > 0 && <><H>Smart folders</H>{saved.filter((q) => q.kind === 'smart').map((q) => <Row key={q.id} label={`Smart folder ${q.name}`} selected={same({ kind: 'smart', id: q.id })} onPress={() => pick({ kind: 'smart', id: q.id })}><Text style={{ color: THEME.ink, fontSize: 16 }}>{q.name}</Text></Row>)}
      <Text style={{ color: THEME.muted, fontSize: 13, paddingHorizontal: 10 }}>Smart folders are made and edited in the web app; they stay current here.</Text></>}
    <H>Notebooks</H>{tree.length ? tree.map(nbRow) : <Text style={{ color: THEME.muted, paddingHorizontal: 10 }}>No notebooks yet.</Text>}
    <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn kind="quiet" label="New notebook" onPress={() => setDlg({ k: 'newNb', parent: null })} /></View>
    <H>Tags</H>{tags.length ? tags.map((t) => tagRow(t)) : <Text style={{ color: THEME.muted, paddingHorizontal: 10 }}>No tags yet. Add them to a note, or type #tag in its text.</Text>}

    {dlg?.k === 'newNb' && <Ask title={dlg.parent ? 'New sub-notebook' : 'New notebook'} placeholder="Name" action="Create" onCancel={() => setDlg(null)} onDone={(v) => run(actions.saveNotebook(null, v, notebooks.length % NOTEBOOK_HUES.length, dlg.parent))} />}
    {dlg?.k === 'renameNb' && <Ask title="Rename notebook" initial={dlg.nb.name} action="Save" onCancel={() => setDlg(null)} onDone={(v) => run(actions.saveNotebook(dlg.nb, v, dlg.nb.hue))} />}
    {dlg?.k === 'hue' && <Sheet title={`Colour for ${dlg.nb.name}`} onClose={() => setDlg(null)}>{NOTEBOOK_HUES.map((h, i) => <Row key={h.name} label={h.name} selected={dlg.nb.hue === i} onPress={() => run(actions.saveNotebook(dlg.nb, dlg.nb.name, i))}><View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: hueColour(i) }} /><Text style={{ color: THEME.ink, fontSize: 16 }}>{h.name}</Text></Row>)}</Sheet>}
    {dlg?.k === 'delNb' && <Confirm title={`Delete “${dlg.nb.name}”?`} body="Its notes and sub-notebooks are not deleted: they move up one level." action="Delete notebook" onCancel={() => setDlg(null)} onDone={() => run(actions.deleteNotebook(dlg.nb.id))} />}
    {dlg?.k === 'renameTag' && <Ask title={`Rename or move #${dlg.tag.path}`} initial={dlg.tag.path} placeholder="For example science/chem" action="Save" onCancel={() => setDlg(null)} onDone={(v) => { void actions.renameTag(dlg.tag.path, v); setDlg(null); }} />}
    {dlg?.k === 'delTag' && <Confirm title={`Remove #${dlg.tag.path}?`} body={`It is taken off ${dlg.tag.count} note${dlg.tag.count === 1 ? '' : 's'}, along with any tags under it. The notes stay.`} action="Remove tag" onCancel={() => setDlg(null)} onDone={() => { void actions.removeTag(dlg.tag.path); setDlg(null); }} />}
  </Sheet>;
}
