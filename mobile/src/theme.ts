import { Appearance } from 'react-native';
import Storage from 'expo-sqlite/kv-store';
import { applyChoice, readChoice, type Palette } from './themeMap';
export const THEME_KEY = 'notecary.themeChoice';
const dark = Appearance.getColorScheme() === 'dark';
export const IS_DARK = dark;
/** Same Sunrise palette as the web app (accent, paper, ink), light and dark. Contrast values are inherited from the web design system. */
const BASE: Palette = dark
  ? { bg: '#16130F', card: '#201C17', ink: '#F4EDE3', muted: '#B5A99A', accent: '#F59E5B', soft: '#2A251F', line: '#3A332B', onAccent: '#1A1208', danger: '#F59595' }
  : { bg: '#FFF9F1', card: '#FFFFFF', ink: '#2A1F14', muted: '#6B5A48', accent: '#B8420C', soft: '#F7EBDC', line: '#E8D7C2', onAccent: '#FFFFFF', danger: '#B3261E' };

/** A saved accent or theme file is read when the app starts, so it applies to every screen (changing it asks for a restart). */
let saved: string | null = null; try { saved = Storage.getItemSync(THEME_KEY); } catch { saved = null; }
export const THEME: Palette = applyChoice(BASE, readChoice(saved), dark ? 'dark' : 'light');
