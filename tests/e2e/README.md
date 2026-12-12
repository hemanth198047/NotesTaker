# Browser checks

These Playwright (Python) scripts drive the built app in Google Chrome. They are not part of `npm test`.

```bash
npm run build && npx vite preview --port 4173 &
pip install playwright            # uses the system Chrome, no browser download
python3 tests/e2e/flow_basic.py      # create, save, reload, search, theme, trash, service worker, offline load
python3 tests/e2e/flow_features.py   # duplicate, pin, archive, trash, notebooks, templates, export, backup, import
python3 tests/e2e/flow_editor.py     # every toolbar action, checklists, links, palette, delete forever
python3 tests/e2e/flow_stage2_1.py   # nested notebooks, bulk actions, layouts, colours
python3 tests/e2e/flow_stage2_2.py   # slash menu, tables, formulas, sections, find, outline, reading, focus
python3 tests/e2e/flow_live.py       # H02: two real browsers edit one shared note at once (own server on 4181)
python3 tests/e2e/flow_phone_live.py  # H02 on the phone's editor page (own server on 4182; needs npm run build:editor)
python3 tests/e2e/axe_audit.py       # axe-core WCAG 2.1 A/AA at phone and desktop sizes, light and dark
python3 tests/e2e/axe_stage2_2.py    # axe on the Stage 2.2 editor screens
python3 tests/e2e/flow_stage2_3.py   # inline tags, wiki links, backlinks, mentions, smart folders, saved searches
python3 tests/e2e/axe_stage2_3.py    # axe on the Stage 2.3 screens
python3 tests/e2e/flow_stage2_4.py   # history, retention, daily notes, tasks, side by side, multi-window
python3 tests/e2e/axe_stage2_4.py    # axe on the Stage 2.4 screens
python3 tests/e2e/flow_stage2_5.py   # flashcards, cloze, review sessions, schedulers, HTML export, print
python3 tests/e2e/axe_stage2_5.py    # axe on the Stage 2.5 screens
python3 tests/e2e/flow_stage3_1.py   # calculator, footnotes, outliner, slides, graph, calendar, courses and exam plan, statistics, timer (fake clock), Anki export, phone layout
python3 tests/e2e/axe_stage3_1.py    # axe on the Stage 3.1 screens (set SHOTS=dir to also save screenshots)
python3 tests/e2e/flow_stage3_2.py   # pictures, paste/drop, OCR, pen, hidden-box cards, files, PDF viewer and highlights, search, exports, backup, offline, phone (needs Pillow; makes its own fixtures)
python3 tests/e2e/axe_stage3_2.py    # axe on the Stage 3.2 screens
python3 tests/e2e/flow_stage3_3.py   # consent, dictation, recording, typing marks, transcript, lecture mode (Chrome fake microphone and a stand-in speech service)
python3 tests/e2e/axe_stage3_3.py    # axe on the Stage 3.3 screens
python3 tests/e2e/flow_stage3_4.py   # handwriting pages, emulated pen (pressure, palm rejection), eraser, document scanning to a 2-page PDF (needs Pillow, qpdf and poppler-utils)
python3 tests/e2e/axe_stage3_4.py    # axe on the Stage 3.4 screens
python3 tests/e2e/flow_stage4_1.py   # block ids, properties, table and board, embedded blocks and queries, front matter, backup round trip
python3 tests/e2e/axe_stage4_1.py    # axe on the Stage 4.1 screens
python3 tests/e2e/flow_stage4_2.py   # canvas: cards, drag, keyboard, arrows, pan and zoom, persistence, backup, phone touch pan
python3 tests/e2e/axe_stage4_2.py    # axe on the canvas screens
python3 tests/e2e/flow_stage4_3.py   # sync: two browser profiles and a real server (it starts and stops the server itself on port 4180; needs a fresh `npm run build`)
python3 tests/e2e/flow_stage4_3b.py  # sync of canvases, attachments (bytes) and account deletion, two browser profiles (starts its own server on 4180)
python3 tests/e2e/flow_stage4_4.py  # end-to-end encryption: three browser profiles, passphrase and recovery-key unlock, raw server file searched for readable text
python3 tests/e2e/axe_stage4_4.py   # axe on the unlock form states
python3 tests/e2e/flow_stage4_5.py  # locked notes, authenticator codes, recovery codes, passkeys with a virtual authenticator (uses http://localhost:4180)
python3 tests/e2e/axe_stage4_5.py   # axe on the lock and two-step screens
python3 tests/e2e/flow_stage1_polish.py  # code highlighting, Markdown source, share target, list filters (preview server on 4173)
python3 tests/e2e/axe_stage1_polish.py   # axe on those screens
python3 tests/e2e/flow_offline.py        # app opens, shows notes and edits with no network (preview server on 4173)
python3 tests/e2e/flow_stage5.py   # share links, password links, the public viewer, shared notebooks with roles (own server on 4180)
python3 tests/e2e/flow_stage6.py   # reminders, import, export, connections (own server on 4180)
python3 tests/e2e/axe_stage6.py    # axe on the Stage 6 dialogs (preview server on 4173)
python3 tests/e2e/flow_stage7.py   # AI assistant against a fake provider, incl. axe (own server on 4180, fake provider on 4199)
python3 tests/e2e/flow_stage8.py   # accents, languages and right-to-left, location, calendar file, citation (own server on 4180, fake Crossref on 4198)
python3 tests/e2e/flow_stage8b.py  # board drag and drop (preview server, 1800 px wide window)
python3 tests/e2e/flow_batchA.py   # tags, block links, rollups, web embeds, BibTeX
python3 tests/e2e/flow_batchB.py   # maths tools, shapes, handwriting reading, video (fake camera)
python3 tests/e2e/flow_batchC.py   # own server on 4180: save retry, conflict compare, server copy, key tools
python3 tests/e2e/flow_folder.py   # notes folder (private file system stand-in)
python3 tests/e2e/flow_batchD.py   # own server on 4180: comments, block merge, presence, class links
python3 tests/e2e/flow_batchE.py   # own server on 4180 + SMTP 2525: extensions in real Chrome, mail in, themes
python3 tests/e2e/flow_batchF.py   # preview server 4173: view sweep with axe, offline, install, crash, Arabic, Spanish
python3 tests/e2e/axe_stage5.py    # axe on the share dialogs, the viewer and the shared-notebook dialogs
python3 tests/e2e/axe_stage4_3.py    # axe on the sync dialog (also starts its own server)
python3 tests/e2e/screenshots.py     # writes screenshots/ (git-ignored)
```
Edit the Chrome path in each script if yours is not `/usr/bin/google-chrome`.

## Batch G flows
- `flow_batchG.py`: build first with `VITE_DAV_ORIGINS=http://127.0.0.1:4198 npm run build`, run it in the background (over 10 minutes), then rebuild with plain `npm run build`.
- `flow_a11y.py`: keyboard and landmark audit against the preview server.

## Phone editor
`flow_phone_editor.py`: run `npm run build:editor` first; it loads the generated editor page in Chrome and drives it with the same messages the phone sends.
