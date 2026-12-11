// Localisation (L04) and right-to-left layout (B15). Keys are the English text itself, so a string that has no translation shows in English and nothing breaks.
import { es } from './es';
import { hi } from './hi';
import { ar } from './ar';

export type LocaleId = 'en' | 'es' | 'hi' | 'ar';
export const LOCALES: { id: LocaleId; label: string; dir: 'ltr' | 'rtl'; tag: string; strings: Record<string, string> }[] = [
  { id: 'en', label: 'English', dir: 'ltr', tag: 'en', strings: {} },
  { id: 'es', label: 'Español', dir: 'ltr', tag: 'es', strings: es },
  { id: 'hi', label: 'हिन्दी', dir: 'ltr', tag: 'hi', strings: hi },
  { id: 'ar', label: 'العربية', dir: 'rtl', tag: 'ar', strings: ar },
];
let current: LocaleId = 'en';
export const getLocale = (): LocaleId => current;
export const localeInfo = (id: LocaleId = current) => LOCALES.find((l) => l.id === id) ?? LOCALES[0];
export const isLocale = (v: unknown): v is LocaleId => LOCALES.some((l) => l.id === v);
export function setLocaleId(id: LocaleId) { current = id; }
/** The language tag for dates and numbers: the chosen language, or the browser's own when English is chosen (so an English reader keeps their regional format). */
export const dateLocale = (): string | undefined => (current === 'en' ? undefined : localeInfo().tag);

/** Translate an English string. `{name}` slots are filled from `vars`. */
export function t(en: string, vars?: Record<string, string | number>): string {
  const s = localeInfo().strings[en] ?? en;
  return vars ? s.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? `{${k}}`)) : s;
}
/** The first locale from the browser's language list that we have, or English. */
export function guessLocale(langs: readonly string[]): LocaleId { for (const l of langs) { const id = l.slice(0, 2).toLowerCase(); if (isLocale(id)) return id; } return 'en'; }
/** How many of the strings the app asks `t()` for have a translation. Used by tests and the docs. */
export const coverage = (id: LocaleId, keys: string[]) => keys.filter((k) => id === 'en' || k in localeInfo(id).strings).length;
