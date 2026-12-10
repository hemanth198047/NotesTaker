export const BRAND = {
  name: 'Marginalia',
  tagline: 'A calm place for your study notes',
  project: 'NotesTaker',
} as const;

/** Notebook accent colours. Each has a light and dark value that passes 4.5:1 as text on its theme's paper. */
export const NOTEBOOK_HUES = [
  { name: 'Ember', light: '#B8420C', dark: '#F59E5B' },
  { name: 'Moss', light: '#3F6B2A', dark: '#9BD07A' },
  { name: 'Teal', light: '#0B6B6B', dark: '#5FD0CF' },
  { name: 'Ocean', light: '#1D5FA8', dark: '#7DB4F2' },
  { name: 'Iris', light: '#5B45B5', dark: '#B3A2F5' },
  { name: 'Plum', light: '#8F2D77', dark: '#E69AD4' },
  { name: 'Rose', light: '#B02A4A', dark: '#F595AE' },
  { name: 'Slate', light: '#4A5470', dark: '#B3BBD0' },
] as const;
