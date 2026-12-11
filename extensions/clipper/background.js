import { clipPage, sendNote, withSource } from './lib.js';
chrome.runtime.onInstalled.addListener(() => chrome.contextMenus.create({ id: 'clip-selection', title: 'Clip selection to Marginalia', contexts: ['selection'] }));
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'clip-selection' || !tab?.id) return;
  const badge = (t, c) => { chrome.action.setBadgeText({ text: t, tabId: tab.id }); chrome.action.setBadgeBackgroundColor({ color: c, tabId: tab.id }); setTimeout(() => chrome.action.setBadgeText({ text: '', tabId: tab.id }), 3000); };
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: clipPage, args: ['selection'] });
    if (!r?.result?.found) throw new Error('empty');
    await sendNote({ title: r.result.title, markdown: withSource(r.result), tags: ['clip'], source: r.result.url }); badge('OK', '#1A7F37');
  } catch { badge('!', '#B3261E'); }
});
