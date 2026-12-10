# Visual Direction and Component System

> **Update (Stage 4 design pass): "Sunrise".** The first palette (warm paper, burnt orange) was judged too muted. The look is now bright and joyful while staying professional: a white page, lavender-tinted panels, an electric-violet accent (`#5B35E8`, gradient to `#8B2FE0`), sunshine yellow for the primary "New note" call to action and for highlights, magenta as the second accent (the margin rule fades from the notebook colour to pink), and a saturated violet-to-magenta sidebar with a colour for each destination. Cards have 16 px radii and soft violet shadows; headings are heavy and tight (Inter or the system UI font, weight 800); note bodies keep the reading serif. Dark mode is a deep indigo night (`#15102E`) with lilac accents, not grey. The app icon is a smiling page with a yellow bookmark. Tokens are in `src/styles/tokens.css`, component styling in the "Sunrise" block at the end of `src/styles/app.css`. Every text and UI pair is checked by `scripts/contrast.mjs` (WCAG AA) and every screen by axe. The token table and "ink and paper" notes below describe the earlier palette and are kept for history; the stylesheet is the source of truth.

## Concept: "the margin"

Study notes live in margins: pencilled asides, highlighter, a ribbon bookmark. Marginalia borrows from the best of paper without imitating it. It should feel like a well-made notebook on a good desk, not a SaaS dashboard.

**Personality details (few, deliberate)**
1. **Ink and paper.** Light theme is warm off-white paper with deep ink-blue text. Dark theme is a charcoal "slate" with warm cream text, not pure black or white.
2. **A margin rule.** The editor has a thin vertical rule at the left of the text column that picks up the notebook's accent colour, like the red line on ruled paper. It is the one decorative line in the app.
3. **Highlighter, not neon.** The accent is a single saturated "highlighter" hue per notebook, used for selection, the pin ribbon and the active notebook marker.
4. **Serif for reading, sans for tools.** Note body and titles use a serif (system "Charter / Iowan Old Style / Georgia" stack), UI chrome uses the system sans. No webfonts: fast, private, offline.
5. **Ribbon bookmark** for pinned notes: a small notch shape at the top-right corner of a list row.

## Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#FBF8F2` | `#1B1D22` | Editor background |
| `--surface` | `#F4F0E7` | `#23262D` | Sidebar, list |
| `--surface-2` | `#ECE6D9` | `#2B2F37` | Hover, inset |
| `--ink` | `#1F2A44` | `#ECE7DB` | Primary text (contrast ≥ 12:1) |
| `--ink-2` | `#4A5470` | `#B9B4A7` | Secondary text (≥ 6:1) |
| `--ink-3` | `#6B7490` | `#9A9588` | Tertiary/meta (≥ 4.5:1) |
| `--line` | `#DDD5C4` | `#363A44` | Borders |
| `--accent` | `#C2410C` | `#F59E5B` | Default accent (burnt orange) |
| `--accent-ink` | `#FFFFFF` | `#1B1D22` | Text on accent |
| `--highlight` | `#FDE68A` | `#5B4B12` | Marker highlight |
| `--danger` | `#B42318` | `#F97066` | Destructive |
| `--ok` | `#1F7A4D` | `#5FD39A` | Saved |
| Notebook palette | 8 hues, each with AA contrast on `--paper` for text and on `--surface` for the dot | | |

Contrast values are verified by `scripts/contrast.mjs` and reported in the Stage 1 record.

**Type scale** (rem, 1.200 ratio): 0.75 · 0.875 · 1 · 1.2 · 1.44 · 1.73 · 2.07. Editor body 1.0625rem / 1.7, measure capped at 68ch. UI base 0.9375rem.

**Space** (4 px base): 4 · 8 · 12 · 16 · 24 · 32 · 48. **Radius**: 6 (controls), 10 (menus, dialogs), 999 (chips). **Shadow**: one soft elevation for menus/dialogs; lists and panes use borders, not shadows. **Motion**: 120 ms ease-out for hover/press, 180 ms for sheets/menus, none when `prefers-reduced-motion`.

## Layout

| Width | Layout |
|---|---|
| ≥ 1100 px | Three panes: sidebar (256) · note list (320) · editor (flex). Panes resizable later. |
| 700–1099 px | Two panes: collapsible sidebar drawer · list and editor side by side (list 300). |
| < 700 px | Single pane with bottom tab bar (Notes, Search, Notebooks, Settings). Opening a note pushes the editor full screen; back returns to the list. Floating "New note" button. |

## Components

| Component | States covered |
|---|---|
| Button (primary, secondary, quiet, danger) | default, hover, focus-visible, pressed, disabled, busy |
| IconButton | same + tooltip + accessible name |
| Chip / Tag | default, selected, removable, focus |
| Menu / Popover | open/close, keyboard roving, typeahead, Esc |
| Dialog / Sheet | focus trap, Esc, scrim click, bottom sheet on mobile |
| Toast | success, error with action ("Undo"), polite live region |
| NoteRow | default, hover, selected, focus, pinned, trashed, loading skeleton |
| Toolbar | wraps on tablet, scrolls on mobile, toggle buttons with `aria-pressed` |
| SaveState | idle, saving, saved, offline, error + retry |
| EmptyState | per context, human copy, one clear action |
| Banner | offline, update ready, storage warning |
| CommandPalette | listbox pattern, fuzzy ranking, recent notes |

## Copy voice

Plain, a little warm, never cute. "Nothing here yet. Start with a blank page or pick a template." Errors say what happened and what to do: "Couldn't save just now. Your text is safe on screen; we'll retry in a few seconds."

## Accessibility targets

WCAG 2.2 AA: text contrast ≥ 4.5:1 (3:1 for large text and UI boundaries), focus ring ≥ 3:1, targets ≥ 44 px on touch (24 px minimum on pointer), no information by colour alone, labelled controls, logical focus order, reduced-motion support, zoom to 200% without loss.
