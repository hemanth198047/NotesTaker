// H02: joins the live session of a note in a shared notebook. 'deciding' lasts until the server answers (or 2.5 s pass), then the editor
// is either the shared kind ('live') or the ordinary one ('plain'), which is what you get anywhere the live connection is not available.
import { useEffect, useRef, useState } from 'react';
import { LiveProvider, type LiveStatus } from '../../live/provider';
import { liveSession } from '../../state/actions';

export interface LiveState { mode: 'plain' | 'deciding' | 'live'; provider: LiveProvider | null; status: LiveStatus; writer: boolean; seed: boolean; others: { name: string; color: string }[]; reason: string }
const OFF: LiveState = { mode: 'plain', provider: null, status: 'offline', writer: false, seed: false, others: [], reason: '' };
const DECIDE_MS = 2500;

/** `canSwitch(seed)` is asked when the room answers: someone who typed while it was connecting keeps their ordinary editor unless their text can be the one put into an empty room. */
export function useLive(note: { id: string; notebookId: string | null }, enabled: boolean, canSwitch: (seed: boolean) => boolean = () => true): LiveState {
  const [state, setState] = useState<LiveState>(enabled ? { ...OFF, mode: 'deciding' } : OFF);
  const key = enabled ? `${note.id}:${note.notebookId ?? ''}` : '';
  const ref = useRef(note); ref.current = note; const canRef = useRef(canSwitch); canRef.current = canSwitch;
  useEffect(() => {
    if (!key) { setState(OFF); return; }
    let dead = false; let p: LiveProvider | null = null; let timer: ReturnType<typeof setTimeout> | null = null;
    setState({ ...OFF, mode: 'deciding' });
    const snap = (mode: LiveState['mode'], reason = ''): LiveState => ({ mode, provider: p, status: p?.status ?? 'offline', writer: p?.writer ?? false, seed: p?.seed ?? false, others: p?.others() ?? [], reason });
    void (async () => {
      const s = await liveSession(ref.current).catch(() => null); if (dead) return;
      if (!s || typeof WebSocket === 'undefined') { setState(OFF); return; }
      p = new LiveProvider({ ...s, factory: (u) => new WebSocket(u) as never });
      const refresh = () => { if (!dead && p) setState((prev) => snap(prev.mode)); };
      p.on('ready', () => { if (dead || !p) return; if (timer) clearTimeout(timer); if (!canRef.current(p.seed)) { p.destroy(); p = null; setState({ ...OFF, reason: 'typed' }); return; } setState(snap('live')); });
      p.on('status', () => { if (dead || !p) return; if (p.status === 'refused') { if (timer) clearTimeout(timer); setState((prev) => (prev.mode === 'live' ? { ...snap('live'), status: 'refused' } : { ...OFF, reason: 'refused' })); } else refresh(); });
      p.on('writer', refresh);
      p.awareness.on('change', refresh);
      timer = setTimeout(() => { if (!dead && p && !p.ready) { p.destroy(); p = null; setState({ ...OFF, reason: 'slow' }); } }, DECIDE_MS);
    })();
    return () => { dead = true; if (timer) clearTimeout(timer); p?.destroy(); p = null; };
  }, [key]);
  return state;
}
