import { useMemo, useState } from 'react';
import { Linking, Text, TextInput, View } from 'react-native';
import Svg, { Polyline, Line } from 'react-native-svg';
import * as Location from 'expo-location';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s } from '../ui';
import type { Note, PMNode } from '../../../src/domain/types';
import { plot, solve, slopeAt, areaBetween, check, show, sides } from '../../../src/domain/mathtools';
import { CalcError } from '../../../src/domain/calc';
import { makePlace, mapLink, placeOf, withPlace } from '../../../src/domain/place';
import { CITE_STYLES, formatCitation, parseBibtex, type CiteSource, type CiteStyle } from '../../../src/domain/citation';
import { doiLookup } from '../../../src/sync/engine';
import { placeLine } from '../media';
import { touch } from '../library';

const msg = (e: unknown) => (e instanceof CalcError || e instanceof Error ? e.message : 'Could not work that out');

/** Graph a function, solve an equation, find a slope or an area. Runs on the phone with a safe expression parser. */
export function MathSheet({ insertText, onClose }: { insertText: (t: string) => void; onClose: () => void }) {
  const [src, setSrc] = useState('x^2 - 4'); const [lo, setLo] = useState('-5'); const [hi, setHi] = useState('5'); const [at, setAt] = useState('1'); const [err, setErr] = useState('');
  const a = Number(lo), b = Number(hi); const ok = Number.isFinite(a) && Number.isFinite(b) && a < b;
  const res = useMemo(() => { setErr(''); if (!src.trim() || !ok) return null; try { check(src.includes('=') ? sides(src).join('-(') + ')' : src); const eq = src.includes('='); const f = eq ? `(${sides(src)[0]})-(${sides(src)[1]})` : src; return { p: plot(f, a, b, 200), roots: solve(src, a, b), f, eq }; } catch (e) { setErr(msg(e)); return null; } }, [src, a, b, ok]);
  const W = 320, H_ = 200; const pts = res ? res.p.xs.map((x, i) => [((x - a) / (b - a)) * W, H_ - ((res.p.ys[i] - res.p.ymin) / Math.max(1e-9, res.p.ymax - res.p.ymin)) * (H_ - 10) - 5] as const).filter(([, y]) => Number.isFinite(y)) : [];
  const zeroY = res ? H_ - ((0 - res.p.ymin) / Math.max(1e-9, res.p.ymax - res.p.ymin)) * (H_ - 10) - 5 : 0;
  const line = (label: string, f: () => string) => { try { return `${label} ${f()}`; } catch (e) { return `${label} ${msg(e)}`; } };
  return <Sheet title="Maths" onClose={onClose}>
    <Text style={s.muted}>Type a function of x (for example x^2 - 4) or an equation (x^2 = 9).</Text>
    <TextInput value={src} onChangeText={setSrc} autoCapitalize="none" autoCorrect={false} style={s.input} accessibilityLabel="Expression or equation" />
    <View style={{ flexDirection: 'row', gap: 8 }}><TextInput value={lo} onChangeText={setLo} keyboardType="numbers-and-punctuation" style={[s.input, { flex: 1 }]} accessibilityLabel="From x" /><TextInput value={hi} onChangeText={setHi} keyboardType="numbers-and-punctuation" style={[s.input, { flex: 1 }]} accessibilityLabel="To x" /></View>
    {err ? <Text accessibilityRole="alert" style={{ color: THEME.danger, marginTop: 8 }}>{err}</Text> : null}
    {res && <View style={{ marginTop: 12 }}><Svg width={W} height={H_} style={{ backgroundColor: THEME.card, borderRadius: 10 }} accessibilityLabel="Graph of the function">
      <Line x1={0} y1={zeroY} x2={W} y2={zeroY} stroke={THEME.line} strokeWidth={1} /><Line x1={((0 - a) / (b - a)) * W} y1={0} x2={((0 - a) / (b - a)) * W} y2={H_} stroke={THEME.line} strokeWidth={1} />
      <Polyline points={pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')} stroke={THEME.accent} strokeWidth={2} fill="none" /></Svg>
      <H>Where it equals zero</H><Text style={{ color: THEME.ink }}>{res.roots.length ? res.roots.map((r) => `x = ${show(r)}`).join(', ') : 'No crossing found in this range.'}</Text>
      <H>Slope and area</H><View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><Text style={s.muted}>at x =</Text><TextInput value={at} onChangeText={setAt} keyboardType="numbers-and-punctuation" style={[s.input, { width: 90, marginTop: 0 }]} accessibilityLabel="Point for the slope" /></View>
      <Text style={{ color: THEME.ink, marginTop: 6 }}>{line('Slope there:', () => show(slopeAt(res.f, Number(at))))}</Text><Text style={{ color: THEME.ink }}>{line(`Area from ${lo} to ${hi}:`, () => show(areaBetween(res.f, a, b)))}</Text>
      <View style={{ marginTop: 12, alignItems: 'flex-start' }}><Btn kind="quiet" small label="Put the answer in the note" onPress={() => insertText(`${src}: ${res.roots.length ? res.roots.map((r) => `x = ${show(r)}`).join(', ') : 'no crossing in range'}`)} /></View></View>}
    <Text style={[s.muted, { marginTop: 12 }]}>This is a calculator and grapher, not a full algebra system: it finds numbers, not symbolic answers.</Text></Sheet>;
}

/** Remember where a note was written. Asked for only when you tap, and kept on the note. */
export function PlaceSheet({ c, note, onSaved, onClose }: { c: Ctx; note: Note; onSaved: (n: Note) => void; onClose: () => void }) {
  const cur = placeOf(note); const [busy, setBusy] = useState(''); const [label, setLabel] = useState(cur?.label ?? '');
  const here = async () => {
    setBusy('Finding where you are…'); const p = await Location.requestForegroundPermissionsAsync(); if (!p.granted) { setBusy('Location permission is off. Turn it on in Settings to tag a place.'); return; }
    try { const l = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }); const pl = makePlace(l.coords.latitude, l.coords.longitude, l.coords.accuracy ?? null, Date.now(), label); if (!pl) { setBusy('Could not read a valid position.'); return; }
      const next = touch(note, { properties: withPlace(note, pl) }, c.device); await c.save(next); onSaved(next); setBusy('Place saved on this note.'); } catch (e) { setBusy(e instanceof Error ? e.message : 'Could not get a position'); }
  };
  const clear = async () => { const next = touch(note, { properties: withPlace(note, null) }, c.device); await c.save(next); onSaved(next); setBusy('Place removed.'); };
  return <Sheet title="Place" onClose={onClose}>
    {cur ? <View><Text style={{ color: THEME.ink, fontSize: 17 }}>{cur.label || 'Tagged place'}</Text><Text style={s.muted}>{placeLine(cur)}</Text><View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}><Btn small kind="quiet" label="Open in maps" onPress={() => void Linking.openURL(mapLink(cur))} /><Btn small kind="danger" label="Remove" onPress={clear} /></View></View> : <Text style={s.muted}>No place on this note.</Text>}
    <H>Tag where you are now</H><TextInput value={label} onChangeText={setLabel} placeholder="Name it (optional), e.g. Library" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Place name" />
    <View style={{ marginTop: 10, alignItems: 'flex-start' }}><Btn label="Use my current location" onPress={here} /></View>
    {busy ? <Text style={[s.muted, { marginTop: 8 }]} accessibilityLiveRegion="polite">{busy}</Text> : null}
    <Text style={[s.muted, { marginTop: 12 }]}>The place is stored on the note and syncs with it (encrypted if you use end-to-end encryption). It is never sent anywhere else.</Text></Sheet>;
}

/** Turn a DOI or pasted BibTeX into a formatted reference and put it in the note. */
export function CiteSheet({ c, insertText, onClose }: { c: Ctx; insertText: (t: string) => void; onClose: () => void }) {
  const [style, setStyle] = useState<CiteStyle>('apa'); const [doi, setDoi] = useState(''); const [bib, setBib] = useState(''); const [found, setFound] = useState<CiteSource[]>([]); const [busy, setBusy] = useState(''); const [ok, setOk] = useState(false);
  const lookup = async () => {
    if (!c.deps) { setBusy('Sign in first.'); return; } if (!ok) { setBusy('Tap "I agree" first: looking up a DOI contacts a third-party service through your server.'); return; }
    setBusy('Looking it up…'); try { const r = await doiLookup(c.deps, doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//, '')); setFound([{ authors: r.authors, year: r.year, title: r.title, journal: r.journal, url: r.url }]); setBusy(''); } catch (e) { setBusy(e instanceof Error ? e.message : 'Lookup failed'); }
  };
  const parse = () => { const l = parseBibtex(bib); setFound(l); setBusy(l.length ? '' : 'No references found in that text.'); };
  return <Sheet title="Citation" onClose={onClose}>
    <H>Style</H><View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>{CITE_STYLES.map((x) => <Btn key={x.id} small kind={style === x.id ? 'primary' : 'quiet'} label={x.label} onPress={() => setStyle(x.id)} />)}</View>
    <H>From a DOI</H><TextInput value={doi} onChangeText={setDoi} autoCapitalize="none" placeholder="10.1000/xyz123" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="DOI" />
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>{!ok && <Btn small kind="quiet" label="I agree to the lookup" onPress={() => setOk(true)} />}<Btn small label="Look up" onPress={lookup} disabled={!doi.trim()} /></View>
    <H>From BibTeX</H><TextInput value={bib} onChangeText={setBib} multiline autoCapitalize="none" placeholder="@article{key, ...}" placeholderTextColor={THEME.muted} style={[s.input, { minHeight: 90 }]} accessibilityLabel="BibTeX" /><View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn small label="Read BibTeX" onPress={parse} disabled={!bib.trim()} /></View>
    {busy ? <Text style={[s.muted, { marginTop: 8 }]} accessibilityLiveRegion="polite">{busy}</Text> : null}
    {found.map((f, i) => <Row key={i} label={`Insert ${f.title}`} onPress={() => { insertText(formatCitation(f, style)); onClose(); }}><Text style={{ color: THEME.ink, flex: 1 }}>{formatCitation(f, style)}</Text></Row>)}
    {found.length > 1 && <View style={{ marginTop: 10, alignItems: 'flex-start' }}><Btn label="Insert all as a list" onPress={() => { insertText(found.map((f) => formatCitation(f, style)).join('\n')); onClose(); }} /></View>}</Sheet>;
}
