// Runs inside the sandboxed plugin frame (no origin, no network). The only way out is postMessage to the app, which checks every request.
type Fn = (ctx: unknown) => unknown;
const cmds = new Map<string, Fn>(); const pending = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>(); let n = 0;
const send = (m: unknown) => window.parent.postMessage(m, '*');
const rpc = (method: string, args?: unknown) => new Promise<unknown>((ok, no) => { const id = ++n; pending.set(id, { ok, no }); send({ t: 'rpc', id, method, args }); });
const marginalia = Object.freeze({
  command(name: string, fn: Fn) { if (typeof name === 'string' && name && typeof fn === 'function' && cmds.size < 20) { cmds.set(name.slice(0, 60), fn); } },
  note: Object.freeze({ get: () => rpc('note.get'), insert: (text: string) => rpc('note.insert', { text }), create: (title: string, text?: string) => rpc('note.create', { title, text }) }),
  toast: (text: string) => rpc('toast', { text }),
});
window.addEventListener('message', async (e: MessageEvent) => {
  if (e.source !== window.parent) return;
  const m = e.data as { t?: string; id?: number; code?: string; name?: string; ctx?: unknown; ok?: boolean; value?: unknown; error?: string };
  if (m.t === 'load' && typeof m.code === 'string') {
    try { new Function('marginalia', `"use strict";\n${m.code}`)(marginalia); send({ t: 'ready', commands: [...cmds.keys()] }); } catch (err) { send({ t: 'error', message: String((err as Error)?.message ?? err).slice(0, 300) }); }
  } else if (m.t === 'run' && typeof m.name === 'string') {
    const fn = cmds.get(m.name); if (!fn) { send({ t: 'result', id: m.id, error: 'No such command.' }); return; }
    try { send({ t: 'result', id: m.id, value: await fn(m.ctx) }); } catch (err) { send({ t: 'result', id: m.id, error: String((err as Error)?.message ?? err).slice(0, 300) }); }
  } else if (m.t === 'rpcResult' && typeof m.id === 'number') {
    const p = pending.get(m.id); pending.delete(m.id); if (p) (m.ok ? p.ok(m.value) : p.no(new Error(m.error ?? 'Not allowed.')));
  }
});
send({ t: 'hello' });
