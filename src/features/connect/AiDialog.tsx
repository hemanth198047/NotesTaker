import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { dateLocale } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { ai, closeDialog, openDialog, openNote, toast } from '../../state/actions';
import type { AiRequest, AiStatus } from '../../sync/engine';
import { cleanValue, showValue } from '../../domain/props';
import { store } from '../../state/store';

type Mode = 'write' | 'cards' | 'tags' | 'ask';
const MODES: { id: Mode; label: string }[] = [{ id: 'write', label: 'Write' }, { id: 'cards', label: 'Flashcards' }, { id: 'tags', label: 'Tags' }, { id: 'ask', label: 'Ask your notes' }];
const WRITE = [['summarize', 'Summarise'], ['explain', 'Explain simply'], ['meeting', 'Meeting or lecture notes'], ['rewrite:simpler', 'Rewrite: simpler'], ['rewrite:shorter', 'Rewrite: shorter'], ['rewrite:formal', 'Rewrite: formal'], ['rewrite:fix', 'Fix spelling and grammar'], ['translate', 'Translate']] as const;
const LANGS = ['English', 'Spanish', 'French', 'German', 'Hindi', 'Telugu', 'Tamil', 'Arabic', 'Chinese', 'Japanese', 'Portuguese'];

/** AI assistant (M01 to M05): the text that will be sent is shown first, nothing is sent until asked, and every result is a suggestion to accept. */
export function AiDialog({ noteId, selection }: { noteId?: string; selection?: string }) {
  const account = useStore((s) => s.sync.account); const note = useStore((s) => (noteId ? s.notes[noteId] : undefined));
  const [st, setSt] = useState<AiStatus | null | undefined>(undefined); const [consent, setConsent] = useState<boolean | null>(null);
  const [mode, setMode] = useState<Mode>(noteId ? 'write' : 'ask');
  const [action, setAction] = useState<string>('summarize'); const [lang, setLang] = useState('Spanish'); const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [out, setOut] = useState<string | null>(null); const [cards, setCards] = useState<{ q: string; a: string; on: boolean }[] | null>(null);
  const [tags, setTags] = useState<{ t: string; on: boolean }[] | null>(null); const [propSugs, setPropSugs] = useState<{ id: string; name: string; value: unknown; on: boolean }[]>([]); const [cites, setCites] = useState<{ id: string; title: string }[]>([]);
  const [agree, setAgree] = useState(false);
  useEffect(() => { if (!account) return; ai.status().then(setSt, () => setSt(null)); void ai.consented().then(setConsent); }, [account]);
  const source = (selection && selection.trim()) || note?.text || ''; const scope = selection && selection.trim() ? 'the selected text' : 'this note';
  const sent = source.slice(0, 20_000);
  const reset = () => { setOut(null); setCards(null); setTags(null); setPropSugs([]); setCites([]); setErr(null); };
  const go = async (req: AiRequest, then: (r: { text?: string; data?: unknown }) => void) => {
    setBusy(true); reset();
    try { if (!consent) { await ai.consent(); setConsent(true); } then(await ai.run(req)); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(false); }
  };
  const run = () => {
    if (mode === 'write') {
      const [task, style] = action.split(':'); const req = task === 'rewrite' ? { task: 'rewrite', text: sent, style } : task === 'translate' ? { task: 'translate', text: sent, lang } : { task, text: sent };
      return go(req as AiRequest, (r) => setOut(r.text ?? ''));
    }
    if (mode === 'cards') return go({ task: 'flashcards', text: sent }, (r) => { const raw = (r.data as { cards?: unknown })?.cards; const list = Array.isArray(raw) ? raw.flatMap((c) => (c && typeof (c as { q?: unknown }).q === 'string' && typeof (c as { a?: unknown }).a === 'string' ? [{ q: (c as { q: string }).q.trim().slice(0, 300), a: (c as { a: string }).a.trim().slice(0, 300), on: true }] : [])).filter((c) => c.q && c.a && !c.q.includes('::') && !c.a.includes('::')).slice(0, 10) : []; if (!list.length) throw new Error('No cards came back. Try again, or choose a note with more facts in it.'); setCards(list); });
    if (mode === 'tags') {
      const fields = noteId ? ai.emptyFields(noteId) : [];
      return go({ task: 'tags', text: sent, vocab: ai.vocab(), fields: fields.map((f) => ({ name: f.name, type: f.type, options: f.options })) }, (r) => {
        const data = r.data as { tags?: unknown; props?: unknown } | undefined; const raw = data?.tags;
        const list = Array.isArray(raw) ? raw.filter((t): t is string => typeof t === 'string').map((t) => t.toLowerCase().replace(/[^\p{L}\p{N}/_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40)).filter(Boolean).slice(0, 5) : [];
        const sugs: { id: string; name: string; value: unknown; on: boolean }[] = [];
        if (data?.props && typeof data.props === 'object') for (const f of fields) { const v = (data.props as Record<string, unknown>)[f.name]; const def = store.get().propDefs.find((d) => d.id === f.id); const ok = def && v !== undefined ? cleanValue(def, v) : undefined; if (ok !== undefined) sugs.push({ id: f.id, name: f.name, value: ok, on: true }); }
        if (!list.length && !sugs.length) throw new Error('No suggestions came back.');
        setTags([...new Set(list)].map((t) => ({ t, on: true }))); setPropSugs(sugs);
      });
    }
    const ps = ai.passages(question); if (!ps.length) { setErr('None of your notes matches those words, so there is nothing to look in.'); return; }
    return go({ task: 'ask', question, passages: ps }, (r) => { setOut(r.text ?? ''); setCites(ps.map((p) => ({ id: p.id, title: p.title }))); });
  };
  const sources = mode === 'ask' ? ai.passages(question).length : 0;
  const needsText = mode !== 'ask';

  return (
    <Dialog title="AI assistant" size="lg" onClose={closeDialog}>
      {!account ? (<><p>The assistant runs through your sync server, which holds the AI key. Sign in to it first.</p><button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'sync' })}>{t('Open Sync')}</button></>)
        : st === undefined ? <p className="muted">{t('Checking…')}</p>
        : !st?.on ? <p>AI is not set up on this server. Whoever runs it sets <code>AI_API_KEY</code> (and optionally <code>AI_PROVIDER</code>, <code>AI_MODEL</code>, <code>AI_BASE_URL</code>); see docs/AI.md. Nothing is sent anywhere until then.</p>
        : (
          <>
            <div role="tablist" aria-label="What to do" className="row-gap">{MODES.filter((m) => m.id === 'ask' || noteId).map((m) => <button key={m.id} type="button" role="tab" aria-selected={mode === m.id} className={`btn btn-sm ${mode === m.id ? 'btn-primary' : 'btn-secondary'}`} onClick={() => { setMode(m.id); reset(); }}>{m.label}</button>)}</div>
            {mode === 'write' && (
              <div className="row-gap"><label className="label" htmlFor="ai-act">Do</label>
                <select id="ai-act" className="field tb-select" value={action} onChange={(e) => setAction(e.target.value)}>{WRITE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                {action === 'translate' && <><label className="label" htmlFor="ai-lang">into</label><select id="ai-lang" className="field tb-select" value={lang} onChange={(e) => setLang(e.target.value)}>{LANGS.map((l) => <option key={l}>{l}</option>)}</select></>}
              </div>
            )}
            {mode === 'ask' && <div className="row-gap"><label className="label" htmlFor="ai-q">Question</label><input id="ai-q" className="field" value={question} maxLength={500} onChange={(e) => setQuestion(e.target.value)} placeholder="What did I write about…?" /></div>}
            {mode === 'cards' && <p className="muted">Up to 10 question and answer cards from {scope}. You choose which to keep. AI can get facts wrong: check each card.</p>}
            {mode === 'tags' && <p className="muted">Suggests tags, preferring the ones you already use.</p>}

            <details open={!consent}><summary>{needsText ? `What will be sent (${sent.length.toLocaleString(dateLocale())} characters from ${scope})` : `What will be sent (short passages from ${sources} matching note${sources === 1 ? '' : 's'}, found on this device)`}</summary>
              <p className="muted">{st.provider} ({st.model}) receives this text through your sync server, which does not keep it. {needsText ? 'Nothing else from your notes is included.' : 'Locked and trashed notes are never included.'}</p>
              {needsText ? <pre className="source-area" tabIndex={0} aria-label="Text to be sent">{sent.slice(0, 1500)}{sent.length > 1500 ? '…' : ''}</pre> : <ul className="plain-list">{ai.passages(question).map((p) => <li key={p.id}>{p.title}</li>)}</ul>}
              {note && sent.length >= 20_000 && <p className="muted">Only the first 20,000 characters are sent.</p>}
            </details>
            {consent === false && <label className="row-gap"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I understand this text leaves my device for the AI provider.</label>}
            <button type="button" className="btn btn-primary" disabled={busy || (consent === false && !agree) || (needsText && !sent.trim()) || (mode === 'ask' && !question.trim())} onClick={() => void run()}>{busy ? 'Working…' : mode === 'ask' ? 'Ask' : 'Go'}</button>
            {needsText && !sent.trim() && <p className="muted">This note has no text yet.</p>}
            {err && <p className="error" role="alert">{err}</p>}

            {out !== null && (
              <div role="status"><h3 className="h-sub">Result</h3><p className="ai-out">{out}</p>
                <p className="muted">AI can be wrong. Check anything that matters.</p>
                <div className="row-gap">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void navigator.clipboard?.writeText(out).then(() => toast('Copied', 'success'))}>{t('Copy')}</button>
                  {noteId && <button type="button" className="btn btn-primary btn-sm" onClick={() => { ai.insert(noteId, out.split(/\n+/).filter(Boolean)); toast('Added to the end of the note', 'success'); closeDialog(); }}>{t('Add to the note')}</button>}
                </div>
                {cites.length > 0 && <><p className="muted">Looked in:</p><ul className="plain-list">{cites.map((c, i) => <li key={c.id}>[{i + 1}] <button type="button" className="btn btn-quiet btn-sm" onClick={() => { closeDialog(); openNote(c.id); }}>{c.title}</button></li>)}</ul></>}
              </div>
            )}
            {cards && noteId && (
              <div><h3 className="h-sub">Choose the cards to keep</h3>
                <ul className="plain-list" aria-label="Suggested cards">{cards.map((c, i) => <li key={i}><label className="row-gap"><input type="checkbox" checked={c.on} onChange={() => setCards(cards.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} /> <span><strong>{c.q}</strong> {c.a}</span></label></li>)}</ul>
                <button type="button" className="btn btn-primary" disabled={!cards.some((c) => c.on)} onClick={() => { const keep = cards.filter((c) => c.on); ai.insert(noteId, keep.map((c) => `${c.q} :: ${c.a}`)); toast(`Added ${keep.length} card${keep.length === 1 ? '' : 's'} to the end of the note`, 'success'); closeDialog(); }}>Add {cards.filter((c) => c.on).length} to the note</button>
              </div>
            )}
            {tags && noteId && propSugs.length > 0 && (
              <div><h3 className="h-sub">Choose the property values to fill in</h3>
                <div className="row-gap" role="group" aria-label="Suggested property values">{propSugs.map((p, i) => <label key={p.id}><input type="checkbox" checked={p.on} onChange={() => setPropSugs(propSugs.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} /> {p.name}: {showValue(p.value as never)}</label>)}</div>
              </div>
            )}
            {tags && noteId && (
              <div><h3 className="h-sub">Choose the tags to add</h3>
                <div className="row-gap" role="group" aria-label="Suggested tags">{tags.map((t, i) => <label key={t.t}><input type="checkbox" checked={t.on} onChange={() => setTags(tags.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} /> {t.t}</label>)}</div>
                <button type="button" className="btn btn-primary" disabled={!tags.some((t) => t.on) && !propSugs.some((p) => p.on)} onClick={() => { ai.addTags(noteId, tags.filter((t) => t.on).map((t) => t.t)); propSugs.filter((p) => p.on).forEach((p) => ai.setField(noteId, p.id, p.value)); toast('Added', 'success'); closeDialog(); }}>Add selected</button>
              </div>
            )}
          </>
        )}
    </Dialog>
  );
}
