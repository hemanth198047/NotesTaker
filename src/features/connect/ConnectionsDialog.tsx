import { useEffect, useRef, useState } from 'react';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, openDialog, connections, toast } from '../../state/actions';
import type { HookRow, TokenRow } from '../../sync/engine';

const KIND: Record<TokenRow['scope'], string> = { inbox: 'Add to Inbox only', write: 'Read and add notes', read: 'Read only' };
const when = (t: number | null) => (t ? new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'never');

/** Web clipper, email-in, API tokens and webhooks (J01, J02, J06). */
export function ConnectionsDialog() {
  const account = useStore((s) => s.sync.account);
  const [tokens, setTokens] = useState<TokenRow[] | null>(null); const [hooks, setHooks] = useState<HookRow[] | null>(null);
  const [name, setName] = useState(''); const [scope, setScope] = useState<TokenRow['scope']>('inbox'); const [url, setUrl] = useState('');
  const [shown, setShown] = useState<{ title: string; value: string } | null>(null); const [err, setErr] = useState<string | null>(null);
  const clip = useRef<HTMLAnchorElement>(null);
  const origin = window.location.origin;
  const bookmarklet = `javascript:(()=>{const s=String(getSelection()).slice(0,4000);window.open('${origin}/?title='+encodeURIComponent(document.title)+'&url='+encodeURIComponent(location.href)+'&text='+encodeURIComponent(s),'_blank')})()`;
  useEffect(() => { clip.current?.setAttribute('href', bookmarklet); }, [bookmarklet]);
  const load = () => { if (!account) return; connections.tokens().then(setTokens, () => setTokens(null)); connections.hooks().then(setHooks, () => setHooks(null)); };
  useEffect(load, [account]);
  const run = async (fn: () => Promise<void>) => { setErr(null); try { await fn(); load(); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); } };
  const copy = (v: string) => { void navigator.clipboard?.writeText(v).then(() => toast('Copied', 'success'), () => toast('Select it and copy by hand.', 'info')); };
  return (
    <Dialog title="Connections" size="lg" onClose={closeDialog}>
      <h3 className="h-sub">Web clipper</h3>
      <p className="muted">Drag this to your bookmarks bar. On any page, select some text if you like and click it: a new note opens here with the page title, address and selection. (A browser extension for full pages and screenshots is not built.)</p>
      <p><a ref={clip} className="btn btn-secondary btn-sm" draggable onClick={(e) => e.preventDefault()}>Clip to Marginalia</a></p>
      <details><summary>Cannot drag it?</summary><p className="muted">Create a bookmark and paste this as its address.</p><textarea className="field source-area" readOnly rows={3} value={bookmarklet} aria-label="Bookmarklet code" onFocus={(e) => e.currentTarget.select()} /></details>

      {!account ? (
        <>
          <hr /><p>Email-in, the API and webhooks need your sync server. Sign in to it first.</p>
          <button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'sync' })}>Open Sync</button>
        </>
      ) : (
        <>
          <hr /><h3 className="h-sub">API tokens and email-in</h3>
          <p className="muted">A token lets another program use your notes without your password. It is shown once. The server must be able to read your notes, so none of this works on an end-to-end encrypted account.</p>
          <form className="row-gap" onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await connections.createToken(name.trim(), scope); setShown({ title: `Token “${r.row.name}” (copy it now)`, value: r.token }); setName(''); }); }}>
            <label className="label" htmlFor="tk-name">Name</label><input id="tk-name" className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Zapier, Shortcut, mail forwarder…" required />
            <label className="label" htmlFor="tk-scope">Can</label>
            <select id="tk-scope" className="field tb-select" value={scope} onChange={(e) => setScope(e.target.value as TokenRow['scope'])}>{(Object.keys(KIND) as TokenRow['scope'][]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select>
            <button type="submit" className="btn btn-primary">Create token</button>
          </form>
          {shown && <div role="status"><strong>{shown.title}</strong><textarea className="field source-area" readOnly rows={2} value={shown.value} aria-label="New token" onFocus={(e) => e.currentTarget.select()} /> <button type="button" className="btn btn-secondary btn-sm" onClick={() => copy(shown.value)}>Copy</button></div>}
          {tokens === null ? <p className="muted">Loading…</p> : tokens.length === 0 ? <p className="muted">No tokens yet.</p> : (
            <ul className="plain-list" aria-label="Tokens">{tokens.map((t) => <li key={t.id}><strong>{t.name}</strong> <span className="muted">{KIND[t.scope]}, last used {when(t.lastUsed)}</span> <button type="button" className="btn btn-quiet btn-sm danger-text" onClick={() => void run(async () => { await connections.deleteToken(t.id); })}>Delete</button></li>)}</ul>
          )}
          <details><summary>How to use a token</summary>
            <p className="muted"><strong>Add a note:</strong> <code>POST {origin}/api/v1/notes</code> with header <code>Authorization: Bearer TOKEN</code> and JSON <code>{'{"title":"…","text":"…","tags":["…"]}'}</code>.<br />
              <strong>Email-in:</strong> forward mail to any inbound-mail service that can call a web address (Cloudflare Email Workers, Postmark, Mailgun routes, Zapier) and point it at <code>POST {origin}/api/inbox</code> with the same header, sending JSON with <code>subject</code>, <code>text</code> and <code>from</code>, or the same fields as a form. Marginalia has no mail address of its own: that needs a public mail server this app does not run.<br />
              <strong>Read:</strong> <code>GET {origin}/api/v1/notes?since=0&amp;limit=50</code> and <code>GET {origin}/api/v1/notes/ID</code> (read or write tokens). Locked and trashed notes are never returned. 60 requests a minute per token.</p></details>

          <hr /><h3 className="h-sub">Webhooks</h3>
          <p className="muted">Marginalia sends a signed message to a web address when a note is added, changed or deleted: note ids and titles, never the text. Addresses must be https and public. After 10 failures in a row a webhook is paused.</p>
          <form className="row-gap" onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await connections.createHook(url.trim()); setShown({ title: 'Signing secret (copy it now). Each message carries an x-marginalia-signature header: sha256= and the HMAC-SHA256 of the body.', value: r.secret }); setUrl(''); }); }}>
            <label className="label" htmlFor="hk-url">Address</label><input id="hk-url" className="field" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/hook" required />
            <button type="submit" className="btn btn-primary">Add webhook</button>
          </form>
          {hooks === null ? null : hooks.length === 0 ? <p className="muted">No webhooks yet.</p> : (
            <ul className="plain-list" aria-label="Webhooks">{hooks.map((h) => <li key={h.id}><code>{h.url}</code> <span className="muted">{h.failures >= 10 ? 'paused after failures' : h.lastStatus === null ? 'not called yet' : h.lastStatus >= 200 && h.lastStatus < 300 ? 'working' : `last answer ${h.lastStatus || 'no reply'}`}</span> <button type="button" className="btn btn-quiet btn-sm danger-text" onClick={() => void run(async () => { await connections.deleteHook(h.id); })}>Delete</button></li>)}</ul>
          )}
        </>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </Dialog>
  );
}
