#!/usr/bin/env python3
"""Writes docs/MOBILE_PARITY.md: every row of the web feature inventory next to its status in the phone app.
Phone status words:  Not started | Written (code exists, not yet run on a phone) | Verified (checked by a test or a run; see the note).
Edit PHONE below when a row changes, then run: python3 scripts/mobile_parity.py"""
import re, collections
PHONE = {
 'A01': ('Written', 'Create, view and edit with the full web editor (every block type opens and saves unchanged).'),
 'A02': ('Written', 'Saves 0.9 s after typing stops and says "Saved".'),
 'A13': ('Written', 'Word count in the top bar.'),
 'B01': ('Verified', 'Headings, bold, italic, strikethrough, highlight, inline code, lists: the editor page ran in Chrome (typing, commands, undo). The native formatting bar itself has not run on a phone. Underline is missing from the bar.'),
 'B03': ('Verified', 'Checklists: toggle from the bar, tap to complete (editor page in Chrome).'),
 'B04': ('Written', 'Insert a 3x3 table from the bar; existing tables display and edit. Row and column tools are not on the bar yet.'),
 'B05': ('Written', 'Code blocks (web extension); the language picker is not on the phone yet.'),
 'B06': ('Written', 'Maths displays (verified in Chrome). Typing or editing a formula has no dialog on the phone yet.'),
 'B07': ('Written', 'Links keep working and are refused when unsafe (verified); a link entry box is not on the bar yet. Web embeds are not shown.'),
 'B09': ('Written', 'Divider button.'),
 'B10': ('Written', 'Indent and outdent buttons for list items.'),
 'B15': ('Written', 'The system spellchecker and automatic text direction are on in the editor.'),
 'C05': ('Written', 'Tapping a [[note link]] opens that note (verified in Chrome); no backlinks panel yet.'),
 'A04': ('Written', 'Pin and unpin.'),
 'A07': ('Written', 'Trash and restore. Delete-forever and the 30-day purge are not on the phone yet.'),
 'C01': ('Written', 'Filter the list by notebook. Creating and editing notebooks is not done yet.'),
 'D01': ('Written', 'Simple text match on title and body. No typo tolerance, highlights or filters yet.'),
 'F03': ('Written', 'All notes live in the phone database; the list and editor work with no connection.'),
 'F05': ('Verified', 'The web app\'s own sync engine runs on the phone storage; tests sign in on a "web" and a "phone" device against the real server: notes, notebooks and pictures cross both ways.'),
 'F06': ('Verified', 'Same merge code as the web: tests edit two different paragraphs on web and phone and both edits survive. No conflict screen on the phone yet.'),
 'L01': ('Written', 'Follows the phone\'s light or dark setting.'),
}
rows = []
for l in open('docs/FEATURE_INVENTORY.md', encoding='utf8'):
    m = re.match(r'^\| ([A-Z]\d{2}) \| (.*?) \|', l)
    if not m or m.group(1)[0] == 'S': continue
    st = re.search(r'\| (Done|In progress|Blocked-web|Not started)\s*\|\s*$', l)
    rows.append((m.group(1), re.sub(r'\s+', ' ', m.group(2)).strip()[:90], st.group(1) if st else '?'))
c = collections.Counter(PHONE.get(r[0], ('Not started',))[0] for r in rows)
out = ['# Notecary phone app: feature parity with the web app', '',
       'Rule: every web feature gets a row here. A row is only "Verified" after a test or a run proved it, and "Written" means the code exists but nobody has run it on a phone yet.', '',
       f'**{len(rows)} features.** Verified: {c["Verified"]}. Written: {c["Written"]}. Not started: {c["Not started"]}.', '',
       '| ID | Feature | Web app | Phone app | Note |', '|---|---|---|---|---|']
for i, name, web in rows:
    s, n = PHONE.get(i, ('Not started', ''))
    out.append(f'| {i} | {name} | {web} | {s} | {n} |')
open('docs/MOBILE_PARITY.md', 'w', encoding='utf8').write('\n'.join(out) + '\n')
print(f'{len(rows)} rows; verified {c["Verified"]}, written {c["Written"]}, not started {c["Not started"]}')
