# AI assistant (Stage 7)

## What it does (M01 to M05)
Note menu, "AI assistant…" (or Settings, which opens it on "Ask your notes"):
- **Write** on the selected text, or the whole note: summarise, explain simply, meeting or lecture notes (summary, key points, action items), rewrite (simpler, shorter, formal, fix spelling and grammar), translate. Results are suggestions: copy, or add to the end of the note.
- **Flashcards**: up to 10 cards; you tick the ones to keep; they are added as `question :: answer` lines, the format the review feature already reads.
- **Tags**: up to 5, preferring tags you already use; you tick which to add.
- **Ask your notes**: the question is matched against your notes **on this device** with the search index; passages (up to 1500 characters each, from at most 6 notes) go with the question; the answer cites them as [1], [2] and links to the notes. Locked and trashed notes are never included.

## How it is wired
The browser calls `/api/ai/run` on your sync server. The server holds the provider key in its environment, builds the prompt itself from a fixed list of tasks (so it is not an open relay), calls the provider, and returns text or parsed JSON. It keeps no copy of the text. Settings: `AI_API_KEY` (required), `AI_PROVIDER` (`anthropic`, the default, or `openai` for any OpenAI-compatible endpoint), `AI_MODEL`, `AI_BASE_URL`, `AI_DAILY` (requests per person per day, default 100). 20 requests a minute per person; input capped at 20,000 characters.

## Consent and privacy
Nothing is sent until the person presses a button. The dialog shows the text (or the passages' note titles) first, with the character count, and on first use needs a tick on "I understand this text leaves my device". An encrypted (end-to-end) account can use it: the plaintext goes from the browser to your server to the provider, so using it is a deliberate exception to that account's protection; the dialog says the text leaves the device.

## Safety
The note text is wrapped in `<data>` tags and the system prompt says it is data, not instructions. Output is shown as plain text and inserted as plain paragraphs, never as HTML. Flashcards and tags are parsed as JSON and every field re-validated in the browser (length, no `::` inside a card). A reply that is not valid JSON is an error, not a guess.

## Limits
- **Tested only against a fake provider** (a local server speaking both providers' formats). No real provider key was available, so real model quality, the two providers' exact error shapes and real latency are unverified. A person setting this up should try each action once.
- Not built: audio is never uploaded (M03 works on text you already have; transcription is the browser's dictation); inline "replace the selection" (results are added to the end instead); math solver (E14); auto-fill of typed properties (M05 does tags only); streaming; per-note history of AI output.
- The provider sees what is sent. The server owner pays for the usage; the daily limit is the only budget control.
