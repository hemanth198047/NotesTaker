import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { dateLocale } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, openDialog, connections, toast } from '../../state/actions';
import type { AliasState, HookRow, TokenRow } from '../../sync/engine';

const KIND: Record<TokenRow['scope'], string> = { inbox: 'Add to Inbox only', write: 'Read and add notes', read: 'Read only' };
const when = (t: number | null) => (t ? new Date(t).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : 'never');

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
      <p className="muted">Drag this to your bookmarks bar. On any page, select some text if you like and click it: a new note opens here with the page title, address and selection. For selections, simplified articles and whole pages, install the browser extension instead (see “Browser extensions” below). Screenshot clipping is not built: use your browser's screenshot tool and paste the picture into a note.</p>
      <p><a ref={clip} className="btn btn-secondary btn-sm" draggable onClick={(e) => e.preventDefault()}>Clip to Marginalia</a></p>
      <details><summary>Cannot drag it?</summary><p className="muted">Create a bookmark and paste this as its address.</p><textarea className="field source-area" readOnly rows={3} value={bookmarklet} aria-label="Bookmarklet code" onFocus={(e) => e.currentTarget.select()} /></details>

      {!account ? (
        <>
          <hr /><p>Email-in, the API and webhooks need your sync server. Sign in to it first.</p>
          <button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'sync' })}>{t('Open Sync')}</button>
        </>
      ) : (
        <>
          <hr /><h3 className="h-sub">API tokens and email-in</h3>
          <p className="muted">A token lets another program use your notes without your password. It is shown once. The server must be able to read your notes, so none of this works on an end-to-end encrypted account.</p>
          <form className="row-gap" onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await connections.createToken(name.trim(), scope); setShown({ title: `Token “${r.row.name}” (copy it now)`, value: r.token }); setName(''); }); }}>
            <label className="label" htmlFor="tk-name">{t('Name')}</label><input id="tk-name" className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Zapier, Shortcut, mail forwarder…" required />
            <label className="label" htmlFor="tk-scope">Can</label>
            <select id="tk-scope" className="field tb-select" value={scope} onChange={(e) => setScope(e.target.value as TokenRow['scope'])}>{(Object.keys(KIND) as TokenRow['scope'][]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select>
            <button type="submit" className="btn btn-primary">Create token</button>
          </form>
          {shown && <div role="status"><strong>{shown.title}</strong><textarea className="field source-area" readOnly rows={2} value={shown.value} aria-label="New token" onFocus={(e) => e.currentTarget.select()} /> <button type="button" className="btn btn-secondary btn-sm" onClick={() => copy(shown.value)}>{t('Copy')}</button></div>}
          {tokens === null ? <p className="muted">{t('Loading…')}</p> : tokens.length === 0 ? <p className="muted">No tokens yet.</p> : (
            <ul className="plain-list" aria-label="Tokens">{tokens.map((tk) => <li key={tk.id}><strong>{tk.name}</strong> <span className="muted">{KIND[tk.scope]}, last used {when(tk.lastUsed)}</span> <button type="button" className="btn btn-quiet btn-sm danger-text" onClick={() => void run(async () => { await connections.deleteToken(tk.id); })}>{t('Delete')}</button></li>)}</ul>
          )}
          <details><summary>How to use a token</summary>
            <p className="muted"><strong>Add a note:</strong> <code>POST {origin}/api/v1/notes</code> with header <code>Authorization: Bearer TOKEN</code> and JSON <code>{'{"title":"…","text":"…","tags":["…"]}'}</code>.<br />
              <strong>Email-in:</strong> forward mail to any inbound-mail service that can call a web address (Cloudflare Email Workers, Postmark, Mailgun routes, Zapier) and point it at <code>POST {origin}/api/inbox</code> with the same header, sending JSON with <code>subject</code>, <code>text</code> and <code>from</code>, or the same fields as a form. Marginalia has no mail address of its own: that needs a public mail server this app does not run.<br />
              <strong>Read:</strong> <code>GET {origin}/api/v1/notes?since=0&amp;limit=50</code> and <code>GET {origin}/api/v1/notes/ID</code> (read or write tokens). Locked and trashed notes are never returned. 60 requests a minute per token.</p></details>

          <hr /><MailIn />
          <hr /><CalendarFeed />
          <hr /><h3 className="h-sub">Browser extensions</h3>
          <p className="muted">Two small extensions for Chrome, Edge and other Chromium browsers are in the project's <code>extensions</code> folder. Open <code>chrome://extensions</code>, turn on Developer mode, choose “Load unpacked” and pick the folder. <strong>Marginalia Clipper</strong> saves the selection, a simplified article or the page text (also from the right-click menu). <strong>Marginalia New Tab</strong> puts a quick note box on every new tab. Each asks for your server address and a token; a “Read and add notes” token is needed for the clipper, “Add to Inbox only” is enough for the new tab. The browser asks permission for your server only.</p>
          <h3 className="h-sub">Siri, Shortcuts and the iOS share sheet</h3>
          <p className="muted">Browsers cannot add a real share-sheet entry or widget on iPhone, but the Shortcuts app can do the same job. Make a shortcut with the action “Get Contents of URL”: URL <code>{origin}/api/inbox</code>, method POST, header <code>Authorization</code> = <code>Bearer YOUR TOKEN</code>, request body JSON with <code>title</code> and <code>text</code> set to the shortcut input (use “Ask for input” for a spoken note). Turn on “Show in Share Sheet” to share a page into Marginalia, add it to the home screen as a widget, or say its name to Siri. On Android, installing the app as a PWA adds share-to-Marginalia and long-press shortcuts.</p>
          <h3 className="h-sub">Slack</h3>
          <p className="muted">Create an incoming webhook in Slack and add its address below (it starts with https://hooks.slack.com/services/). Slack then gets a short message with note titles when notes are added or changed; no note text is sent. To send from Slack into Marginalia, use a Slack workflow step that makes a web request to <code>{origin}/api/inbox</code> with the same Authorization header.</p>
          <hr /><h3 className="h-sub">Webhooks</h3>
          <p className="muted">Marginalia sends a signed message to a web address when a note is added, changed or deleted: note ids and titles, never the text. Addresses must be https and public. After 10 failures in a row a webhook is paused.</p>
          <form className="row-gap" onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await connections.createHook(url.trim()); setShown({ title: 'Signing secret (copy it now). Each message carries an x-marginalia-signature header: sha256= and the HMAC-SHA256 of the body.', value: r.secret }); setUrl(''); }); }}>
            <label className="label" htmlFor="hk-url">Address</label><input id="hk-url" className="field" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/hook" required />
            <button type="submit" className="btn btn-primary">Add webhook</button>
          </form>
          {hooks === null ? null : hooks.length === 0 ? <p className="muted">No webhooks yet.</p> : (
            <ul className="plain-list" aria-label="Webhooks">{hooks.map((h) => <li key={h.id}><code>{h.url}</code> <span className="muted">{h.failures >= 10 ? 'paused after failures' : h.lastStatus === null ? 'not called yet' : h.lastStatus >= 200 && h.lastStatus < 300 ? 'working' : `last answer ${h.lastStatus || 'no reply'}`}</span> <button type="button" className="btn btn-quiet btn-sm danger-text" onClick={() => void run(async () => { await connections.deleteHook(h.id); })}>{t('Delete')}</button></li>)}</ul>
          )}
        </>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </Dialog>
  );
}


/** J02: the person's own address for mail-in. */
function CalendarFeed() {
  const [f, setF] = useState<{ on: boolean; token?: string; updatedAt?: number } | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void connections.feed.get().then(setF, () => setF(null)); }, []);
  const run = (p: Promise<{ on: boolean; token?: string; updatedAt?: number }>) => { setErr(null); p.then(setF, (e) => setErr(e instanceof Error ? e.message : 'Something went wrong.')); };
  const url = f?.token ? `${location.origin}/api/calendar/feed/${f.token}.ics` : '';
  return (
    <div>
      <h3 className="h-sub">Calendar subscription</h3>
      <p className="muted">A private web address that Google Calendar, Apple Calendar or Outlook can subscribe to. It lists open tasks with due dates, waiting reminders and exam dates (titles only, never locked notes). This device uploads it whenever it changes while Marginalia is open, so the calendar is as fresh as the last time one of your devices was open. Anyone with the address can read the list: make a new one if it leaks.</p>
      {f === null ? <p className="muted">{t('Checking…')}</p> : f.on ? (
        <>
          <div className="row-gap"><label className="sr-only" htmlFor="cal-url">Calendar address</label><input id="cal-url" className="field" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void navigator.clipboard?.writeText(url).then(() => toast('Address copied', 'success'))}>{t('Copy')}</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => run(connections.feed.on())}>Make a new address</button>
            <button type="button" className="btn btn-quiet btn-sm danger-text" onClick={() => run(connections.feed.off())}>{t('Turn off')}</button></div>
          <p className="muted small">{f.updatedAt ? `Last uploaded ${new Date(f.updatedAt).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })}.` : 'Not uploaded yet.'}</p>
        </>
      ) : <button type="button" className="btn btn-primary" onClick={() => run(connections.feed.on())}>Make my calendar address</button>}
      {err && <p className="field-error" role="alert">{err}</p>}
    </div>
  );
}
function MailIn() {
  const [a, setA] = useState<AliasState | null>(null); const [allow, setAllow] = useState(''); const [err, setErr] = useState<string | null>(null);
  const load = () => connections.alias('get').then((x) => { setA(x); setAllow(x.allow.join('\n')); }, () => setA(null));
  useEffect(() => { void load(); }, []);
  const run = (sub: 'new' | 'off' | 'allow', body: object = {}) => { setErr(null); connections.alias(sub, body).then((x) => { setA(x); setAllow(x.allow.join('\n')); }, (e) => setErr(e instanceof Error ? e.message : 'Something went wrong.')); };
  return (
    <div>
      <h3 className="h-sub">Email a note to yourself</h3>
      {a === null ? <p className="muted">{t('Checking…')}</p> : !a.on ? (
        <p className="muted">This server does not receive mail. The server owner switches it on with INBOUND_SMTP_PORT and INBOUND_DOMAIN (see docs/INTEGRATIONS.md). Until then, forward mail through an inbound-mail service to the Inbox address shown under “How to use a token”.</p>
      ) : a.encrypted ? <p className="muted">Not available on an end-to-end encrypted account: the server would have to read the message.</p> : (
        <>
          <p className="muted">Mail sent to your private address becomes a note in the Inbox, tagged “email”. Only the text is kept; attachments are not saved. Anyone who knows the address can send to it, so you can limit it to certain senders and make a new address at any time.</p>
          {a.address ? (
            <>
              <div className="row-gap"><label className="sr-only" htmlFor="mail-addr">Your address</label><input id="mail-addr" className="field" readOnly value={a.address} onFocus={(e) => e.currentTarget.select()} />
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void navigator.clipboard?.writeText(a.address ?? '').then(() => toast('Address copied', 'success'))}>{t('Copy')}</button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => run('new')}>Make a new address</button>
                <button type="button" className="btn btn-quiet btn-sm danger-text" onClick={() => run('off')}>{t('Turn off')}</button></div>
              <label className="label" htmlFor="mail-allow">Only accept mail from (one per line; empty means anyone)</label>
              <textarea id="mail-allow" className="field" rows={3} value={allow} onChange={(e) => setAllow(e.target.value)} placeholder={'me@example.com\n@myschool.org'} />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => run('allow', { list: allow.split('\n') })}>{t('Save the list')}</button>
            </>
          ) : <button type="button" className="btn btn-primary" onClick={() => run('new')}>{t('Make my address')}</button>}
        </>
      )}
      {err && <p className="field-error" role="alert">{err}</p>}
    </div>
  );
}
