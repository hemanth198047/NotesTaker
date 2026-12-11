# Languages and right-to-left (Stage 8)
- `src/i18n/index.ts`: `t('English text')` returns the translation or the English text itself. Catalogs: `es.ts`, `hi.ts`, `ar.ts` (keys are the English strings). A unit test fails if a string asked for with `t()` is missing from a catalog, or a catalog holds a string nobody asks for.
- The language is chosen from the browser's list on first run, then kept (setting `locale`, and `marginalia-locale` in localStorage). It sets `lang` and `dir` on the page.
- Right to left: flex and grid layouts mirror with `dir`; the style sheets use logical properties (`inline-start`, `inset-inline-end`); a few overrides sit at the end of `app.css`.
- To add a language: add a catalog, add it to `LOCALES`, translate every key (the test lists the missing ones).
- **Coverage is partial**: about 40 strings (navigation, settings headings, main buttons). Everything else shows in English. The translations are not professional and have not been reviewed by native speakers. Date formats follow the browser, not this setting.

## Batch F update

About 130 more everyday strings are translated, dates and month names follow the chosen language, and layouts mirror in Arabic. The translations are machine quality and need review by native speakers.
