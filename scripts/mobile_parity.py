#!/usr/bin/env python3
"""Writes docs/MOBILE_PARITY.md: every row of the web feature inventory next to its status in the phone app.
Phone status words:  Not started | Written (code exists, not yet run on a phone) | Verified (checked by a test or a run; see the note).
Edit PHONE below when a row changes, then run: python3 scripts/mobile_parity.py"""
import re, collections
PHONE = {
 'E01': ('Written', 'Attach > Take a photo / Choose pictures; shrunk to 2048 px; shown in the note (editor page loads them as data addresses). Pasting is not applicable on a phone.'),
 'E02': ('Written', 'Attach > Attach files; opening a PDF or any file hands it to another app. Reading a PDF inside Notecary is not on the phone yet.'),
 'E03': ('Written', 'Attach > Record audio, with a recording bar; saved as an attachment. Needs a development build (microphone).'),
 'E04': ('Written', 'What you type while recording is marked by time; the player lists those lines and jumps to them. Tapping a line inside the note itself is not wired on the phone.'),
 'E05': ('Written', 'Recording with transcript uses the phone\'s speech recognition and keeps the lines with the recording. Needs a development build.'),
 'E06': ('Written', 'More > Dictate into the note. Needs a development build.'),
 'E07': ('Written', 'Attach > Record a video (camera app, up to 3 minutes). Playing it inside Notecary is not on the phone yet; it opens in another app.'),
 'E08': ('Written', 'Attach > Handwriting page: finger or stylus (pressure used where the phone reports it), colours, thickness, undo.'),
 'E09': ('Written', 'Clean shape (line, box, oval, triangle) and Read with the AI assistant (your server, only when tapped). Offline handwriting recognition is not on the phone.'),
 'E10': ('Written', 'Attach > Scan a document: camera or photos, trim edges, turn, then one PDF or pictures. Automatic edge detection is not on the phone.'),
 'E11': ('Written', 'Mark up > Read text: your server\'s AI assistant reads the picture (only when tapped). Offline OCR is not on the phone.'),
 'E13': ('Written', 'Mark up a picture: strokes saved as a layer, the original is not changed.'),
 'E14': ('Written', 'More > Maths: graph, solve, slope, area with the same safe parser as the web.'),
 'E15': ('Written', 'More > Place: tag where you are (asked only when tapped), open in maps, remove.'),
 'G11': ('Written', 'Picture cards: drag boxes over a picture; Review shows them.'),
 'G13': ('Written', 'More > Lecture recordings: playback with typed lines and transcript to jump around. No slides or PDF pane.'),
 'G14': ('Written', 'More > Citation: DOI lookup (through your server, with a consent tap) or BibTeX, four styles.'),
 'D06': ('Written', 'Handwriting can be read into text and put in the note. Searching inside handwriting is not on the phone yet.'),
 'A10': ('Written', 'Select (or long-press): favorite, archive, tag, move, trash for many notes. Logic tested in Node.'),
 'A11': ('Written', 'View button cycles comfortable, compact and cards; kept on the phone.'),
 'B02': ('Written', 'Markdown shortcuts work while typing (same editor); More > Markdown source edits the note as Markdown and warns about what Markdown cannot hold.'),
 'B08': ('Written', 'Insert > Collapsible section; existing ones open and close.'),
 'B11': ('Written', 'Insert button: headings, lists, checklist, quote, code, table, divider, collapsible, formula, footnote, note link, calculation, date.'),
 'B12': ('Written', 'More > Reading settings: font, size and line width; kept on the phone.'),
 'B13': ('Written', 'More > Focus mode hides the bars.'),
 'B14': ('Written', 'More > Present as slides: new slide at each heading 1 or 2 and divider; tap Next.'),
 'B16': ('Written', 'More > Outline; tap a heading to jump to it.'),
 'B17': ('Written', 'Insert > Calculation shows the answer as you type and inserts it; the web editor\'s inline calculation also runs in the page.'),
 'B18': ('Written', 'Insert > Footnote; More > Footnotes to edit, jump to or remove them.'),
 'C07': ('Written', 'Tools > Note graph (and More > Links and graph): links to, linked from, notes with no links, and an optional map. List-first, as planned.'),
 'C12': ('Written', 'Tools > Canvases: view a canvas made on the web and open its notes. Moving cards is not on the phone.'),
 'D02': ('Written', 'Filter button: colour, age, and contains checklists, pictures, files, links or code.'),
 'D04': ('Written', 'Tools > Go to note: prefix, word-start and tag matching. Logic tested in Node.'),
 'F01': ('Written', 'More > Version history: list, line diff against now, restore (restore itself is kept in history). Snapshots every 5 minutes of editing.'),
 'F02': ('Written', 'Choose 30 days, one year or forever in Version history.'),
 'A09': ('Written', 'New note button on the list. Share-in and quick actions come in the native batch.'),
 'G01': ('Written', 'Tools > New from template: the same templates as the web.'),
 'G02': ('Written', 'Today\'s daily note from Tools > New from template, or any day from the Calendar.'),
 'G03': ('Written', 'Tools > Tasks: all checklist items, set or clear a date, tick (repeating tasks move to their next date). Logic tested in Node.'),
 'G06': ('Written', 'Tools > Calendar: month grid with notes, tasks due and exams per day. Logic tested in Node.'),
 'G07': ('Written', 'Cards written in notes are found and reviewed (logic tested in Node).'),
 'G08': ('Written', 'Cloze cards are found and reviewed; writing one is by typing {{c1::text}} (no select-to-cloze button yet).'),
 'G09': ('Written', 'Review screen with FSRS or SM-2, new-card limit and answer preview. Scheduling logic tested in Node.'),
 'G10': ('Written', 'Tools > Courses and exams: set an exam date and see the daily plan.'),
 'G12': ('Written', 'Tools > Study statistics: streak, retention, 14-day charts, card breakdown.'),
 'G15': ('Written', 'Tasks has a Board view with one column per group. Cards are moved by changing the date, not by dragging.'),
 'G16': ('Written', 'Tools > Focus timer, with a daily total. Runs only while the screen is open.'),
 'C14': ('Written', 'Tools > Courses and exams: notes, cards, due now, days to exam per course.'),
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
 'A03': ('Written', 'Make a copy, from Note details.'),
 'A05': ('Written', 'Favorite switch in Note details; a Favorites list in the Library.'),
 'A06': ('Written', 'Archived switch in Note details; an Archive list in the Library.'),
 'A08': ('Written', 'Pick a note colour in Note details. The list does not show note colours yet.'),
 'A04': ('Written', 'Pin and unpin.'),
 'A07': ('Written', 'Trash and restore. Delete-forever and the 30-day purge are not on the phone yet.'),
 'C01': ('Verified', 'Create, rename, recolour, move notes in, delete (notes move up, nothing is lost): rules tested in Node against the web app\'s own domain code; the screens have not run on a phone. Emoji and exam date are not editable on the phone yet.'),
 'C02': ('Verified', 'Nested notebooks to the web app\'s depth limit, with cycle and depth checks (tested); the list of a notebook includes its sub-notebooks. Moving a notebook to another parent has no screen yet.'),
 'C03': ('Verified', 'Tags on a note, a nested tag tree with counts, filter by tag, rename or move a tag and everything under it, remove a tag (all tested). Tag colours and icons are not on the phone.'),
 'C04': ('Verified', 'Typing #tag in the text adds the tag, same code as the web (tested).'),
 'C05': ('Verified', 'Linked-from and links-to lists in Note details (tested); tapping a note link opens it. Making a link needs the web editor\'s typing shortcut, no picker yet.'),
 'C06': ('Written', 'Mentioned-in list (the finding is tested); turning a mention into a link is not on the phone yet.'),
 'C09': ('Verified', 'Smart folders made on the web appear in the Library and stay current (tested). Making and editing them is not on the phone yet.'),
 'C10': ('Written', 'Property values can be edited in Note details (text, number, date, checkbox, choice). Table and board views and defining properties are not on the phone yet.'),
 'D01': ('Verified', 'The web app\'s own search index: ranked results, word starts and typos (tested). Highlighted snippets and attachment text are not on the phone yet.'),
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
