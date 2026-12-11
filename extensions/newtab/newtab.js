import { getSettings, saveSettings, sendNote } from './lib.js';
const $ = (id) => document.getElementById(id);
const say = (t, bad = false) => { $('msg').textContent = t; $('msg').className = bad ? 'err' : ''; };
async function save() {
  const text = $('body').value.trim(); if (!text && !$('title').value.trim()) { say('Write something first.', true); return; }
  try { say('Saving…'); await sendNote({ title: $('title').value.trim() || text.split('\n')[0].slice(0, 80), text, tags: [] }); $('body').value = ''; $('title').value = ''; say('Saved to your Inbox.'); $('body').focus(); }
  catch (e) { say(e instanceof Error ? e.message : 'That did not work.', true); }
}
$('f').onsubmit = (e) => { e.preventDefault(); void save(); };
$('body').onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(); } };
$('clear').onclick = () => { $('body').value = ''; $('title').value = ''; say(''); };
$('save').onclick = async () => { try { await saveSettings($('srv').value, $('tok').value); say('Settings saved.'); } catch (e) { say(e instanceof Error ? e.message : 'Could not save.', true); } };
getSettings().then((s) => { $('srv').value = s.server; $('tok').value = s.token; if (!s.server || !s.token) $('set').open = true; });
