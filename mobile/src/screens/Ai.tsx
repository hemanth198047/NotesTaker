import { useMemo, useState } from 'react';
import { Text, TextInput, View, Switch } from 'react-native';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s } from '../ui';
import type { Note, PMNode } from '../../../src/domain/types';
import { SearchIndex } from '../../../src/domain/search';
import { agreeAi, aiAgreed, aiReady, runAi } from '../ai';
import { cardLines, LANGS, passages, readCards, readTags, requestFor, vocab, WRITE_ACTIONS, type CardDraft } from '../aiTasks';
import { touch } from '../library';
import { normalizeTags } from '../../../src/domain/tags';
import { cleanDefs, cleanValue, withField, fieldsOf } from '../../../src/domain/props';

type Mode = 'write' | 'cards' | 'tags' | 'ask';
const para = (t: string): PMNode => ({ type: 'paragraph', content: [{ type: 'text', text: t.slice(0, 5000) }] });

/** The AI assistant: summarise, rewrite, translate, make flashcards, suggest tags and properties, or ask across your notes. Runs on your server and sends only the text shown, after you agree once. */
export function AiSheet({ c, note, selection, insertParagraphs, onSaved, onClose }: { c: Ctx; note: Note | null; selection?: string; insertParagraphs?: (p: string[]) => void; onSaved?: (n: Note) => void; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>(note ? 'write' : 'ask'); const [action, setAction] = useState('summarize'); const [lang, setLang] = useState('English'); const [question, setQuestion] = useState(''); const [useSel, setUseSel] = useState(!!selection);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [out, setOut] = useState(''); const [cards, setCards] = useState<CardDraft[] | null>(null); const [tags, setTags] = useState<{ t: string; on: boolean }[] | null>(null); const [cites, setCites] = useState<{ id: string; title: string }[]>([]); const [agreed, setAgreed] = useState<boolean | null>(null); const [ok, setOk] = useState(false);
  const index = useMemo(() => { const i = new SearchIndex(); i.rebuild(c.notes); return i; }, [c.notes]); const sent = (useSel && selection ? selection : note?.text ?? '').slice(0, 12000);
  useMemo(() => { void aiAgreed(c).then(setAgreed); }, [c]);
  const run = async () => {
    setBusy(true); setErr(''); setOut(''); setCards(null); setTags(null); setCites([]);
    try {
      const no = await aiReady(c); if (no) throw new Error(no); if (!agreed) { if (!ok) throw new Error('Tick the box to agree first.'); await agreeAi(c); setAgreed(true); }
      if (mode === 'write') setOut((await runAi(c, requestFor(action, sent, lang))).text ?? '');
      else if (mode === 'cards') { const l = readCards((await runAi(c, { task: 'flashcards', text: sent })).data); if (!l.length) throw new Error('No cards came back. Try a note with more facts in it.'); setCards(l); }
      else if (mode === 'tags') { const r = await runAi(c, { task: 'tags', text: sent, vocab: vocab(c.notes) }); const l = readTags(r.data); if (!l.length) throw new Error('No suggestions came back.'); setTags(l.map((t) => ({ t, on: true }))); }
      else { const ps = passages(c.notes, index, question); if (!ps.length) throw new Error('None of your notes matches those words, so there is nothing to look in.'); setOut((await runAi(c, { task: 'ask', question, passages: ps })).text ?? ''); setCites(ps.map((p) => ({ id: p.id, title: p.title }))); }
    } catch (e) { setErr(e instanceof Error ? e.message : 'The assistant could not answer.'); } finally { setBusy(false); }
  };
  const addTags = async () => { if (!note || !tags) return; const next = touch(note, { tags: normalizeTags([...note.tags, ...tags.filter((t) => t.on).map((t) => t.t)]) }, c.device); await c.save(next); onSaved?.(next); setTags(null); c.say('Tags added'); };
  const MODES: { id: Mode; label: string }[] = [{ id: 'write', label: 'Write' }, { id: 'cards', label: 'Flashcards' }, { id: 'tags', label: 'Tags' }, { id: 'ask', label: 'Ask your notes' }];
  return <Sheet title="AI assistant" onClose={onClose}>
    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>{MODES.filter((m) => m.id === 'ask' || note).map((m) => <Btn key={m.id} small kind={mode === m.id ? 'primary' : 'quiet'} label={m.label} onPress={() => setMode(m.id)} />)}</View>
    {mode === 'write' && <View><H>What to do</H><View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>{WRITE_ACTIONS.map((a) => <Btn key={a.id} small kind={action === a.id ? 'primary' : 'quiet'} label={a.label} onPress={() => setAction(a.id)} />)}</View>
      {action === 'translate' && <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>{LANGS.map((l) => <Btn key={l} small kind={lang === l ? 'primary' : 'quiet'} label={l} onPress={() => setLang(l)} />)}</View>}</View>}
    {mode === 'ask' && <View><H>Question</H><TextInput value={question} onChangeText={setQuestion} maxLength={500} placeholder="What do my notes say about…" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Question" /><Text style={s.muted}>Up to six matching notes (never locked ones) are sent as short passages.</Text></View>}
    {mode === 'tags' && <Text style={[s.muted, { marginTop: 8 }]}>Suggests tags, preferring the ones you already use.</Text>}
    {mode !== 'ask' && selection ? <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 10 }}><Switch value={useSel} onValueChange={setUseSel} accessibilityLabel="Only the selected text" /><Text style={{ color: THEME.ink }}>Only the selected text</Text></View> : null}
    {mode !== 'ask' && <Text style={[s.muted, { marginTop: 8 }]}>Sends {sent.length ? `${sent.length} characters` : 'no text yet'} to your server's assistant.</Text>}
    {agreed === false && <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 10 }}><Switch value={ok} onValueChange={setOk} accessibilityLabel="I agree to send this text to my server's AI assistant" /><Text style={{ color: THEME.ink, flex: 1 }}>I agree to send this text to my server's AI assistant.</Text></View>}
    <View style={{ marginTop: 12, alignItems: 'flex-start' }}><Btn label={busy ? 'Working…' : 'Go'} onPress={run} disabled={busy || (mode !== 'ask' && !sent.trim()) || (mode === 'ask' && !question.trim()) || (agreed === false && !ok)} /></View>
    {err ? <Text accessibilityRole="alert" style={{ color: THEME.danger, marginTop: 10 }}>{err}</Text> : null}
    {out ? <View><H>Result</H><Text selectable style={{ color: THEME.ink, lineHeight: 22 }}>{out}</Text>{cites.length > 0 && <Text style={s.muted}>Sources: {cites.map((x, i) => `[${i + 1}] ${x.title}`).join('  ')}</Text>}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>{note && insertParagraphs && <Btn small label="Add to the note" onPress={() => { insertParagraphs(out.split(/\n+/).filter(Boolean)); onClose(); }} />}{cites.map((x, i) => <Btn key={x.id} small kind="quiet" label={`Open [${i + 1}]`} onPress={() => { onClose(); c.open(x.id); }} />)}</View></View> : null}
    {cards && <View><H>Choose the cards to add</H>{cards.map((k, i) => <Row key={i} selected={k.on} label={`${k.q} :: ${k.a}`} onPress={() => setCards(cards.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))}><Text style={{ color: THEME.ink, flex: 1 }}>{k.on ? '☑' : '☐'} {k.q} → {k.a}</Text></Row>)}
      <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn label="Add to the note" disabled={!cards.some((k) => k.on) || !insertParagraphs} onPress={() => { insertParagraphs!(cardLines(cards)); onClose(); }} /></View></View>}
    {tags && <View><H>Choose the tags to add</H><View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>{tags.map((t, i) => <Btn key={t.t} small kind={t.on ? 'primary' : 'quiet'} label={`#${t.t}`} onPress={() => setTags(tags.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} />)}</View><View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn label="Add tags" onPress={addTags} disabled={!tags.some((t) => t.on)} /></View></View>}
  </Sheet>;
}
