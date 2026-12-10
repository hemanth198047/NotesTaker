# Browser checks

These Playwright (Python) scripts drive the built app in Google Chrome. They are not part of `npm test`.

```bash
npm run build && npx vite preview --port 4173 &
pip install playwright            # uses the system Chrome, no browser download
python3 tests/e2e/flow_basic.py      # create, save, reload, search, theme, trash, service worker, offline load
python3 tests/e2e/flow_features.py   # duplicate, pin, archive, trash, notebooks, templates, export, backup, import
python3 tests/e2e/flow_editor.py     # every toolbar action, checklists, links, palette, delete forever
python3 tests/e2e/axe_audit.py       # axe-core WCAG 2.1 A/AA at phone and desktop sizes, light and dark
python3 tests/e2e/screenshots.py     # writes screenshots/ (git-ignored)
```
Edit the Chrome path in each script if yours is not `/usr/bin/google-chrome`.
