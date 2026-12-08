# Fix 6 plan: how the AI record-type suggestion is shown

Status: **approved by the owner 2026-10-26; built**. Owner also confirmed: weak guesses stored, server-side reason check, bulk filing skips flagged items, reason at least 10 characters.
Follows Fix 5 (commit 579927f, prompt `classify-v2`, local only).

## 1. What was agreed (owner, 2026-10-26)

| AI result | TMF artifact box | AI box |
|---|---|---|
| Top score **70 % or more** | Filled in with the top artifact, purple label "Filled by AI: 91 %. Check before filing." The person can change it. | All suggestions, each with **Use** |
| Top score **20–69 %** | Empty; the person chooses | Suggestions, each with **Use** |
| Trial record, but nothing reaches **20 %** | Empty | **Amber** note: "No record type fits clearly", the reason, a page quote, and "check that the right artifact is switched on for this study". Link "Show the AI's guesses" |
| **Not a clinical trial record** | Empty | **Red** note: "Not a clinical trial record. Check it and reject it.", the reason, a page quote. Link "Show the AI's guesses" |

- Behind "Show the AI's guesses": the weak guesses with their scores, each with **Use**.
- Filing after a red note, or filing with one of the hidden weak guesses, needs a short answer to
  **"Why are you filing this?"**. It is saved with the AI decision record.
- The person always decides: file, change or reject.

## 2. What changes

### 2.1 AI prompt: `classify-v3` (`lib/api/ai.ts`)
- The AI always writes one overall sentence (`overall_reason`) with page evidence, in every case. Today it only
  gives a reason per guess, and those name artifacts.
- The server sorts the result into one of four outcomes: `prefill` (≥ 70), `suggest` (20–69),
  `no_clear_match` (< 20) or `not_trial_record`. The thresholds live in one small shared file
  (`lib/ai-thresholds.ts`, `MIN_SHOWN = 20`, `PREFILL = 70`) so the page and the server use the same numbers.
- Guesses under 20 % are **stored**, in a separate `low_confidence_guesses` list, never in `suggestions`. Today they
  are thrown away and the user sees an error. Storing them keeps the full AI answer for audit and inspection.
- Under 20 % no longer gives an error message; it is saved like any other result.

### 2.2 AI box (`app/platform/AiAssist.tsx`)
- The four displays from the table above.
- "Show the AI's guesses" is closed by default; it opens the list with **Use** buttons.

### 2.3 Document Intake form (`app/platform/DocumentIntake.tsx`)
- **Prefill at 70 %:** when a result arrives with outcome `prefill` and the artifact box is still empty, the box is
  filled with the top artifact. It never overwrites:
  - a choice the person already made
  - an artifact set from the Study Story
  - a document type the person picked
- **Purple label** next to the box while it still holds the AI's choice. It disappears once the person changes it.
- **"Why are you filing this?"** field appears above File to TMF when it is needed (red note, or a hidden guess is
  the chosen artifact). File to TMF stays disabled until it is filled in (at least 10 characters).
  "What happens next:" line: "This reason is saved with the AI's record of this document."

### 2.4 Filing (server, the real safety check)
- `POST /intake/:id/file` takes an optional `ai_override_reason`. **Before** filing, the route checks the latest
  classification result. If the reason is needed and missing, it refuses with a clear message. The page check
  alone is not enough: a page can be bypassed.
- **Bulk filing** (`/intake/bulk`, action `file`) cannot ask for one reason per document. Items that need a reason are
  **skipped** with "File this one on its own: the AI flagged it". The other items are filed as today.

### 2.5 Database (SQL first, DEV then PROD)
- `settle_ai_recommendations(p_intake, p_note default null)`: one new optional parameter. When given, it is saved as
  the decision note instead of "Settled at filing".
- `settle_ai_recommendations` reads the top artifact from `suggestions` as today. When a person files a document the
  AI gave no suggestion for, it is recorded as **modified** (the person chose differently from the AI). No new
  table, no new column.

### 2.6 Documents
- `docs/validation/ai-accuracy-protocol.md` → v0.4: prompt `classify-v3`; report how often the 70 % prefill was
  kept or changed, and how the 20 % / 70 % cut-offs performed. Still before the first run, so the study measures v3.
- `docs/trust/ai-description.md`: describe the four outcomes and the 70 % prefill.

## 3. Tests
- **Unit:** prompt text pinned to `classify-v3`; the outcome sorting at 19 / 20 / 69 / 70 %; weak guesses never in
  `suggestions`.
- **Integration (DEV):** each of the four outcomes is stored; filing a red item without a reason is refused, with a
  reason it files and the note is saved; bulk filing skips flagged items; settling marks "no suggestion" as modified.
- **E2E (browser, DEV):** a 91 % result fills the box with the purple label; changing it removes the label; a
  red result shows the note, the hidden guesses open, and File to TMF waits for the reason.
- **Real-AI check (DEV):** the Grade 4 lesson PDF gives the red note; a real protocol still gets its record type.

## 4. Risks and how they are handled
| Risk | Handling |
|---|---|
| People file a 70 %+ prefill without looking | Purple "check before filing" label; kept/changed rates measured in the accuracy study |
| A real trial document is called "not a trial record" | Red note never blocks: the person can still file, with a reason. Counted in the study |
| 20 % / 70 % are guesses until the accuracy study runs | Both are constants in one file; changed after DD-071 with a documented reason |
| The study's protocol and prompt drift apart | Unit test pins the text; protocol updated in the same commit |

## 5. Order of work
1. SQL: `settle_ai_recommendations` with `p_note` on DEV, check, then PROD (owner runs PROD).
2. Server: prompt v3, outcomes, filing check, bulk skip.
3. Page: AI box and Intake form.
4. Tests, build, compliance check, local commit.
5. Real-AI check on DEV with the lesson PDF and a protocol; then push when the owner agrees.
