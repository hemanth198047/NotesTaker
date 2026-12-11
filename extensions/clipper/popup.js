import { clipPage, getSettings, saveSettings, sendNote, withSource } from './lib.js';
const $ = (id) => document.getElementById(id);
const say = (t, bad = false) => { $('msg').textContent = t; $('msg').className = bad ? 'err' : ''; };

async function targetTab() {
  const forced = Number(new URLSearchParams(location.search).get('tabId')); // lets a test aim at a tab
  if (forced) return chrome.tabs.get(forced);
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); return t;
}
async function clip(mode) {
  try {
    const tab = await targetTab(); if (!tab?.id) throw new Error('No page to clip.');
    if (!/^https?:/.test(tab.url ?? '')) throw new Error('Only web pages can be clipped.');
    say('Reading the page…');
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: clipPage, args: [mode] });
    const c = r?.result; if (!c?.found) throw new Error(mode === 'selection' ? 'Select some text on the page first.' : 'Nothing readable was found on this page.');
    say('Saving…'); await sendNote({ title: c.title, markdown: withSource(c), tags: ['clip'], source: c.url });
    say('Saved to Marginalia.');
  } catch (e) { say(e instanceof Error ? e.message : 'That did not work.', true); }
}
async function shot() {
  try {
    const tab = await targetTab(); if (!tab?.id) throw new Error('No page to clip.');
    if (!/^https?:/.test(tab.url ?? '')) throw new Error('Only web pages can be clipped.');
    say('Taking the picture…');
    const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 80 });
    say('Saving…'); await sendNote({ title: `Screenshot: ${tab.title || tab.url}`.slice(0, 300), markdown: `Source: ${tab.url}`, tags: ['clip', 'screenshot'], source: tab.url, images: [{ name: 'screenshot.jpg', data: url.split(',')[1] }] });
    say('Saved to Marginalia.');
  } catch (e) { say(e instanceof Error ? e.message : 'That did not work.', true); }
}
$('shot').onclick = shot;
$('sel').onclick = () => clip('selection'); $('art').onclick = () => clip('article'); $('page').onclick = () => clip('page');
$('save').onclick = async () => { try { await saveSettings($('srv').value, $('tok').value); say('Settings saved.'); } catch (e) { say(e instanceof Error ? e.message : 'Could not save.', true); } };
getSettings().then((s) => { $('srv').value = s.server; $('tok').value = s.token; if (!s.server || !s.token) $('set').open = true; });
