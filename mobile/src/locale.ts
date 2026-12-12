/** Language on the phone (L04): the web app's four languages plus phone strings. The choice is kept in the phone's settings. Right-to-left layout for Arabic applies after the app restarts. */
import { I18nManager } from 'react-native';
import { LOCALES, guessLocale, isLocale, setLocaleId, t as tr, type LocaleId } from '../../src/i18n';
import type { Repo } from '../../src/data/repo';
import { PHONE_STRINGS } from './phoneStrings';

let merged = false;
function merge() { if (merged) return; merged = true; for (const l of LOCALES) if (l.id !== 'en') Object.assign(l.strings, PHONE_STRINGS[l.id as 'es' | 'hi' | 'ar']); }
export const t = tr;
export async function initLocale(repo: Repo): Promise<LocaleId> {
  merge(); const saved = await repo.getSetting<string>('locale', '');
  const id: LocaleId = isLocale(saved) ? saved : guessLocale([Intl.DateTimeFormat().resolvedOptions().locale ?? 'en']); setLocaleId(id);
  const rtl = LOCALES.find((l) => l.id === id)?.dir === 'rtl'; if (I18nManager.isRTL !== rtl) { I18nManager.allowRTL(rtl); I18nManager.forceRTL(rtl); }
  return id;
}
export async function chooseLocale(repo: Repo, id: LocaleId): Promise<{ restart: boolean }> {
  merge(); await repo.setSetting('locale', id); setLocaleId(id); const rtl = LOCALES.find((l) => l.id === id)?.dir === 'rtl'; const need = I18nManager.isRTL !== rtl;
  if (need) { I18nManager.allowRTL(rtl); I18nManager.forceRTL(rtl); } return { restart: need };
}
export const LANGUAGES = LOCALES.map((l) => ({ id: l.id, label: l.label }));
