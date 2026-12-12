# Notecary phone app: feature parity with the web app

Rule: every web feature gets a row here. A row is only "Verified" after a test or a run proved it, and "Written" means the code exists but nobody has run it on a phone yet.

**138 features.** Verified: 11. Written: 127. Not started: 0.

| ID | Feature | Web app | Phone app | Note |
|---|---|---|---|---|
| A01 | Create, edit and view notes | Done | Written | Create, view and edit with the full web editor (every block type opens and saves unchanged). |
| A02 | Autosave with visible save state ("Saving… / Saved / Offline, will sync") | Done | Written | Saves 0.9 s after typing stops and says "Saved". |
| A03 | Duplicate a note | Done | Written | Make a copy, from Note details. |
| A04 | Pin notes to top of list | Done | Written | Pin and unpin. |
| A05 | Favorites / shortcuts list | Done | Written | Favorite switch in Note details; a Favorites list in the Library. |
| A06 | Archive and unarchive | Done | Written | Archived switch in Note details; an Archive list in the Library. |
| A07 | Trash, restore, delete forever, retention window (30 days) | Done | Written | Trash and restore. Delete-forever and the 30-day purge are not on the phone yet. |
| A08 | Note colour | Done | Written | Pick a note colour in Note details. The list does not show note colours yet. |
| A09 | Quick capture (one-key new note, share target, quick note) | Done | Written | New note button on the list. Share-in and quick actions come in the native batch. |
| A10 | Multi-select and bulk actions | Done | Written | Select (or long-press): favorite, archive, tag, move, trash for many notes. Logic tested in Node. |
| A11 | List density and card view | Done | Written | View button cycles comfortable, compact and cards; kept on the phone. |
| A12 | Two notes side by side | Done | Written | Note menu > Show another note beside this: a second pane on wide screens (tablets, foldables, landscape). It is editable and saves itself like the main note; Swap and Close. Needs a wide screen. |
| A13 | Word count and reading time | Done | Written | Word count in the top bar. |
| B01 | Rich text: headings, bold, italic, underline, strike, highlight, quote, lists | Done | Verified | Headings, bold, italic, strikethrough, highlight, inline code, lists: the editor page ran in Chrome (typing, commands, undo). The native formatting bar itself has not run on a phone. Underline is missing from the bar. |
| B02 | Markdown shortcuts while typing, and Markdown source mode | Done | Written | Markdown shortcuts work while typing (same editor); More > Markdown source edits the note as Markdown and warns about what Markdown cannot hold. |
| B03 | Checklists with tap-to-complete | Done | Verified | Checklists: toggle from the bar, tap to complete (editor page in Chrome). |
| B04 | Tables | Done | Written | Insert a 3x3 table from the bar; existing tables display and edit. Row and column tools are not on the bar yet. |
| B05 | Code blocks with syntax highlighting | Done | Written | Code blocks (web extension); the language picker is not on the phone yet. |
| B06 | Math: inline and block LaTeX | Done | Written | Maths displays (verified in Chrome). Typing or editing a formula has no dialog on the phone yet. |
| B07 | Links and web embeds | Done | Written | Links keep working and are refused when unsafe (verified); a link entry box is not on the bar yet. Web embeds are not shown. |
| B08 | Collapsible sections | Done | Written | Insert > Collapsible section; existing ones open and close. |
| B09 | Horizontal dividers | Done | Written | Divider button. |
| B10 | Outliner mode (nested bullets as first-class blocks) | Done | Written | Indent and outdent buttons for list items. |
| B11 | Slash menu to insert blocks | Done | Written | Insert button: headings, lists, checklist, quote, code, table, divider, collapsible, formula, footnote, note link, calculation, date. |
| B12 | Reading typography settings (font, size, line width, theme) | Done | Written | More > Reading settings: font, size and line width; kept on the phone. |
| B13 | Focus mode (hides chrome) | Done | Written | More > Focus mode hides the bars. |
| B14 | Presentation mode | Done | Written | More > Present as slides: new slide at each heading 1 or 2 and divider; tap Next. |
| B15 | Spellcheck and RTL text | Done | Written | The system spellchecker and automatic text direction are on in the editor. |
| B16 | Outline (table of contents) panel | Done | Written | More > Outline; tap a heading to jump to it. |
| B17 | Inline calculations ("math notes") | Done | Written | Insert > Calculation shows the answer as you type and inserts it; the web editor's inline calculation also runs in the page. |
| B18 | Footnotes | Done | Written | Insert > Footnote; More > Footnotes to edit, jump to or remove them. |
| C01 | Notebooks (one per course or subject) | Done | Verified | Create, rename, recolour, move notes in, delete (notes move up, nothing is lost): rules tested in Node against the web app's own domain code; the screens have not run on a phone. Emoji and exam date are not editable on the phone yet. |
| C02 | Nested notebooks and sections | Done | Verified | Nested notebooks to the web app's depth limit, with cycle and depth checks (tested); the list of a notebook includes its sub-notebooks. Moving a notebook to another parent has no screen yet. |
| C03 | Tags, including nested tags (`course/topic`) | Done | Verified | Tags on a note, a nested tag tree with counts, filter by tag, rename or move a tag and everything under it, remove a tag (all tested). Tag colours and icons are not on the phone. |
| C04 | Inline `#tags` in text | Done | Verified | Typing #tag in the text adds the tag, same code as the web (tested). |
| C05 | Wiki links `[[Note]]` and backlinks panel | Done | Verified | Linked-from and links-to lists in Note details (tested); tapping a note link opens it. Making a link needs the web editor's typing shortcut, no picker yet. |
| C06 | Unlinked mentions | Done | Written | Mentioned-in list (the finding is tested); turning a mention into a link is not on the phone yet. |
| C07 | Graph view | Done | Written | Tools > Note graph (and More > Links and graph): links to, linked from, notes with no links, and an optional map. List-first, as planned. |
| C08 | Block references and transclusion | Done | Written | Block menu: copy a link to a block, and embed another note's block (live) or a copy; pick from your notes. Embeds render in the editor page. |
| C09 | Smart folders (saved filters that stay current) | Done | Verified | Smart folders made on the web appear in the Library and stay current (tested). Making and editing them is not on the phone yet. |
| C10 | Properties (typed metadata) and table/board views | Done | Written | Note menu > Properties: every type, add, rename, change choices, remove. Table and board views are not on the phone yet. Logic tested. |
| C11 | Relations and rollups | Done | Written | Related notes and rollup (count, sum, average, smallest, largest) in Note menu > Properties. Not built: two-way relations. Logic tested. |
| C12 | Canvas / whiteboard of notes | Done | Written | Tools > Canvases: view a canvas made on the web and open its notes. Moving cards is not on the phone. |
| C13 | Tag icons and colours | Done | Written | Library > Tags > Colour and icon (the same colours and 8 icons as the web). Shown before each tag name as an icon, so never colour-only. Stored on this phone only; the web app does not sync settings either. Logic tested. |
| C14 | Course dashboard: notes per course, next exam, due cards | Done | Written | Tools > Courses and exams: notes, cards, due now, days to exam per course. |
| D01 | Full-text search with highlighted snippets and typo tolerance | Done | Verified | The web app's own search index: ranked results, word starts and typos (tested). Highlighted snippets and attachment text are not on the phone yet. |
| D02 | Filters by notebook, tag, type, colour, date | Done | Written | Filter button: colour, age, and contains checklists, pictures, files, links or code. |
| D03 | Saved searches | Done | Written | Searches saved on the web show in the list filter; saving new ones on the phone is not done. |
| D04 | Quick switcher and command palette | Done | Written | Tools > Go to note: prefix, word-start and tag matching. Logic tested in Node. |
| D05 | Search inside attachments (PDF, images via OCR, audio transcripts) | Done | Written | Search also finds notes by text saved with their attachments: recording transcripts, PDF highlights and notes, and picture text read earlier. The phone does not run OCR itself. |
| D06 | Handwriting search | Done | Written | Handwriting can be read into text and put in the note. Searching inside handwriting is not on the phone yet. |
| D07 | Queries embedded in notes | Done | Written | Insert > Query. A query block lists matching notes in the phone editor page (checked in the browser flow); the native Insert menu entry is not run on a phone. |
| D08 | Find within a note | Done | Written | Note tools > Find in note, with count and next/previous. |
| E01 | Images in notes (paste, drop, camera) | Done | Written | Attach > Take a photo / Choose pictures; shrunk to 2048 px; shown in the note (editor page loads them as data addresses). Pasting is not applicable on a phone. |
| E02 | File attachments and PDF viewing | Done | Written | Attach > Attach files; opening a PDF or any file hands it to another app. Reading a PDF inside Notecary is not on the phone yet. |
| E03 | Audio recording inside a note | Done | Written | Attach > Record audio, with a recording bar; saved as an attachment. Needs a development build (microphone). |
| E04 | Recording synced to what you typed (tap text to jump to audio) | Done | Written | What you type while recording is marked by time; the player lists those lines and jumps to them. Tapping a line inside the note itself is not wired on the phone. |
| E05 | Transcription | Done | Written | Recording with transcript uses the phone's speech recognition and keeps the lines with the recording. Needs a development build. |
| E06 | Dictation into the editor | Done | Written | More > Dictate into the note. Needs a development build. |
| E07 | Video or webcam recording | Done | Written | Attach > Record a video (camera app, up to 3 minutes). Playing it inside Notecary is not on the phone yet; it opens in another app. |
| E08 | Handwriting and sketches (stylus and finger) | Done | Written | Attach > Handwriting page: finger or stylus (pressure used where the phone reports it), colours, thickness, undo. |
| E09 | Ink to text, shapes and math | Done | Written | Clean shape (line, box, oval, triangle) and Read with the AI assistant (your server, only when tapped). Offline handwriting recognition is not on the phone. |
| E10 | Document scanning (camera → cropped PDF) | Done | Written | Attach > Scan a document: camera or photos, trim edges, turn, then one PDF or pictures. Automatic edge detection is not on the phone. |
| E11 | OCR: grab text from an image | Done | Written | Mark up > Read text: your server's AI assistant reads the picture (only when tapped). Offline OCR is not on the phone. |
| E12 | PDF annotation: highlight and note on slides/textbooks | Done | Written | Media > Read and highlight opens a PDF inside Notecary: four highlight colours, notes, list and remove; saved with the attachment. Run in a browser flow (10/10), not on a phone. |
| E13 | Image annotation | Done | Written | Mark up a picture: strokes saved as a layer, the original is not changed. |
| E14 | Math solver / graphing | Done | Written | More > Maths: graph, solve, slope, area with the same safe parser as the web. |
| E15 | Location tagging | Done | Written | More > Place: tag where you are (asked only when tapped), open in maps, remove. |
| F01 | Version history with restore | Done | Written | More > Version history: list, line diff against now, restore (restore itself is kept in history). Snapshots every 5 minutes of editing. |
| F02 | Long retention of history | Done | Written | Choose 30 days, one year or forever in Version history. |
| F03 | Offline-first operation | Done | Written | All notes live in the phone database; the list and editor work with no connection. |
| F04 | Offline and connection states in UI | Done | Written | Status line says "Offline" in plain words and the app retries on return to the front and every minute. Wording tested. |
| F05 | Cross-device sync | Done | Verified | The web app's own sync engine runs on the phone storage; tests sign in on a "web" and a "phone" device against the real server: notes, notebooks and pictures cross both ways. |
| F06 | Conflict handling (no silent data loss) | Done | Verified | Same merge code as the web: tests edit two different paragraphs on web and phone and both edits survive. No conflict screen on the phone yet. |
| F07 | Choose or self-host storage | In progress | Written | More > Server: set and test the address of your self-hosted Notecary server. Same limit as the web: only the self-hosted SQLite server is a sync target; no Postgres, WebDAV or cloud-drive sync. |
| F08 | Idempotent writes and failed-save retry queue | Done | Written | Unsent changes stay marked in the phone database (shared sync code), so a failed sync loses nothing and is retried. Not yet tested with a real outage. |
| G01 | Templates (lecture, Cornell, reading, problem set) | Done | Written | Tools > New from template: the same templates as the web. |
| G02 | Daily notes / journal | Done | Written | Today's daily note from Tools > New from template, or any day from the Calendar. |
| G03 | Tasks with due date and recurrence | Done | Written | Tools > Tasks: all checklist items, set or clear a date, tick (repeating tasks move to their next date). Logic tested in Node. |
| G04 | Reminders (time-based) | Done | Written | Remind me in the note menu; local notifications ring with the app closed, no server. Tested: which reminders get scheduled. |
| G05 | Location reminders | Blocked-web | Written | Note menu > Remind me > "When I arrive somewhere": place and radius saved on the note, watched in the background on this phone only. Needs a development build and "always" location. Never run on a device. |
| G06 | Calendar view of notes, tasks and exams | Done | Written | Tools > Calendar: month grid with notes, tasks due and exams per day. Logic tested in Node. |
| G07 | Flashcards written inside notes | Done | Written | Cards written in notes are found and reviewed (logic tested in Node). |
| G08 | Cloze deletions | Done | Written | Cloze cards are found and reviewed; writing one is by typing {{c1::text}} (no select-to-cloze button yet). |
| G09 | Spaced repetition scheduler (FSRS default, SM-2 option) | Done | Written | Review screen with FSRS or SM-2, new-card limit and answer preview. Scheduling logic tested in Node. |
| G10 | Exam scheduler: set date, get daily study plan | Done | Written | Tools > Courses and exams: set an exam date and see the daily plan. |
| G11 | Image occlusion cards | Done | Written | Picture cards: drag boxes over a picture; Review shows them. |
| G12 | Review statistics and streaks | Done | Written | Tools > Study statistics: streak, retention, 14-day charts, card breakdown. |
| G13 | Lecture mode (audio + notes + slides side by side) | Done | Written | More > Lecture recordings: playback with typed lines and transcript to jump around. No slides or PDF pane. |
| G14 | Citation and reference manager link | Done | Written | More > Citation: DOI lookup (through your server, with a consent tap) or BibTeX, four styles. |
| G15 | Kanban board of tasks | Done | Written | Tasks has a Board view with one column per group. Cards are moved by changing the date, not by dragging. |
| G16 | Study session timer | Done | Written | Tools > Focus timer, with a daily total. Runs only while the screen is open. |
| H01 | Share by link (read-only) and publish as web page | Done | Written | Note menu > Share a link: read-only link, optional password, expiry, view count, publish as a page. |
| H02 | Real-time co-editing | Done | Written | Live co-editing with shared cursors and names: the editor page runs the same shared-editing code as the web, and the phone app holds the connection to the server. One person saves; offline edits merge on return. Checked with two copies of the editor page against the real server (13 checks); the phone app's part (EditorView relay, live chip) is not run on a phone. Same limits as the web. |
| H03 | Comments and @mentions | Done | Written | Note menu > Comments, with @mentions. |
| H04 | Per-person permissions (view / edit) | Done | Written | Invite people as viewer or editor from Shared notebooks. |
| H05 | Shared notebooks / team workspaces | Done | Written | Tools > Shared notebooks: create, invite, join with a link, roles, leave, delete. |
| H06 | Password-protected links and view analytics | Done | Written | Password and view counts in the share sheet. |
| H07 | Teacher distributes pages to students | Done | Written | Class links, one per student, in a shared notebook. |
| H08 | Custom domain for published notes | Done | Written | Shows the publishing address the server uses; custom domains are set on the server. |
| I01 | Export a note as Markdown | Done | Written | Note menu > Export or print > Markdown, through the share sheet. |
| I02 | Export to HTML and PDF; print | Done | Written | HTML with pictures, PDF and print through the phone's own print service. Logic tested. |
| I03 | Full backup and restore (JSON) | Done | Written | Tools > Import and export: JSON backup with files, and restore that keeps newer notes. Logic tested. |
| I04 | Import Markdown files | Done | Written | Markdown and text files, many at once, via the document picker. Logic tested. |
| I05 | Import Evernote ENEX, Notion, Obsidian vaults | Done | Written | Evernote .enex, Notion and Obsidian zips, with a preview before importing. Logic tested. |
| I06 | Open file formats, optional local folder storage | Done | Written | Markdown zip with notebook folders. A folder that stays in sync is not possible on phones; use the zip. |
| I07 | Scheduled encrypted email backup | Done | Written | Backup by email: address, every N days, send now. Needs a server with mail set up and an unencrypted account. |
| I08 | Anki deck export (cloze-compatible) | Done | Written | Basic and cloze files for Anki through the share sheet. Logic tested. |
| J01 | Web clipper (article, simplified, full page, screenshot) | Done | Written | On the phone, sharing a link from a browser saves it as a note (see J03). Cleaned article text and screenshots are not done; the browser extension is the full clipper. |
| J02 | Email-to-note | Done | Written | Tools > Connections: private address and allowed senders. |
| J03 | Share into the app from other apps | Blocked-web | Written | Share to Notecary from other apps: text, links, pictures and files become a note tagged "shared". Needs a development build (share extension). Link only: the page text is not fetched. Logic tested. |
| J04 | Home-screen widgets | Blocked-web | Written | iPhone: small and medium Today widget. Android: a Today widget (react-native-android-widget) with the same numbers and New note / Tasks taps. Neither shows note text. Both need a development build and a real device. |
| J05 | Siri / Shortcuts / system automation | Blocked-web | Written | App-icon quick actions, notecary:// links for Shortcuts, and iPhone App Shortcuts for Siri ("New note in Notecary", "Search Notecary", "My tasks in Notecary") from a Swift file added by a config plugin. The Swift file has not been compiled yet (needs a Mac or an EAS iOS build); prebuild adds it to the project. |
| J06 | Public API and webhooks, Zapier/IFTTT | Done | Written | Tools > Connections: access tokens and webhooks. |
| J07 | Plugins and themes | Done | Written | More > Colours and themes: accent presets and the same theme file as the web (unreadable colour pairs refused); applies after reopening the app. More > Plugins: the same plugin files as the web, switched off until you confirm, each in a locked-down hidden page with no network (the page and its limits checked in Chrome, 9 checks; not inside the phone WebView). The writing page inside notes keeps its own colours. |
| J08 | Browser new-tab quick entry | Done | Written | Phone version: More > Quick capture opens Notecary on a blank new note at start-up; also the quick action, widget and Siri. The browser new-tab page itself is web-only. |
| J09 | Calendar, Slack and email integrations | Done | Written | Tools > Connections: calendar feed address and a .ics file. Updated when the button is pressed, not in the background. |
| K01 | End-to-end encryption of synced content | Done | Written | Tools > End-to-end encryption. Needs a development build because the key derivation is native. Not run. |
| K02 | Locked notes (passcode / biometric) | Done | Written | Passcode lock per note, optional fingerprint or face, relocks after a minute in the background. Not run on a phone. |
| K03 | 2FA and passkeys | Done | Written | Authenticator app and recovery codes. Passkeys are not offered on the phone. |
| K04 | Encrypted attachments | Done | Written | Attachments are sealed by the shared sync engine when the account is end-to-end encrypted (same code as the web). Attachments of an individually locked note are not separately sealed on the phone. Device-unverified. |
| K05 | No third-party trackers; data-use disclosure screen | Done | Written | Account and privacy screen says what is sent where; no trackers are included. |
| K06 | Account export and deletion | Done | Written | Download a copy of the server data, and delete the account. |
| K07 | Local-only mode with no account | Done | Written | "Use without an account" at first start. |
| L01 | Light, dark and system themes | Done | Written | Follows the phone's light or dark setting. |
| L02 | Keyboard shortcuts with in-app cheat sheet | Done | Written | Phone has no shortcut keys to learn; Tools > Help and gestures lists what the controls and typing patterns do. |
| L03 | Accessibility: screen reader, focus, reduced motion, touch targets | In progress | Written | Buttons and rows carry labels and roles, 44 pt targets, status messages are announced. A person must still do a TalkBack / VoiceOver pass on a device. |
| L04 | Localisation | In progress | Written | More > Language: English, Spanish, Hindi, Arabic for the main buttons and menus (machine translations, not reviewed by a native speaker); Arabic switches to right-to-left after restart. Other screens stay English. |
| L05 | Installable PWA with offline shell | Done | Written | Phone version: the app is installed from the store and carries its own code and data, so it opens and works offline. The browser "install" banner is web-only. |
| L06 | Stylus-first input | Done | Written | Handwriting page ignores a resting palm or second finger and uses pen pressure where the phone reports it. Not tried with a real stylus. |
| L07 | Multi-window | Done | Written | The phone system's split-screen and the in-app side-by-side pane work. Opening several separate Notecary windows is not offered. |
| L08 | Onboarding with realistic sample content | Done | Written | Three sample notes on first start in an empty library; test checks their cards work. |
| L09 | Empty, loading, offline and error states for every screen | Done | Written | Empty, loading, offline and error states on the screens, plus a catch-all "Something went wrong, your notes are safe" screen with Try again. |
| M01 | Summarise, rewrite, translate selection | Done | Written | Note menu > AI assistant: summarise, rewrite, translate, on the selection or the note. Asks for consent first. |
| M02 | Ask questions across your notes | Done | Written | AI assistant > Ask your notes; shows which notes the answer came from. Locked notes are never sent. |
| M03 | Meeting/lecture summary from transcript | Done | Written | AI assistant > meeting summary with tasks. Logic tested. |
| M04 | Generate flashcards and quizzes from a note | Done | Written | AI assistant > flashcards you can edit before they are added. Logic tested. |
| M05 | Auto-fill properties and tags | Done | Written | AI assistant > suggested tags. Auto-filling other properties is not done on the phone. |
