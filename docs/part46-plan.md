# Part 46: Participant360 questionnaire library (FHIR Questionnaire format)

Phase 1 (first half) of `docs/participant360/plan.md`. Status: **built on DEV 2026-11-25, waiting for owner review**
(local commits 78f62b5..baa4bb1; migration `20261222000001` on DEV only).

**Result:** unit 33/33 (`tests/unit/p360-questionnaire.test.ts`), integration 57/57 (`p360-library` + `p360-accounts`,
including 24 shared answer cases run against the database), browser tests `tests/e2e/p360-library.mjs` 19/19 and
`tests/e2e/p360-signin.mjs` 19/19, build and pre-commit clean.

**Changes from the plan while building:**
- The old `instruments` "org isolation" policy let any organisation member insert, change and hard-delete
  questionnaires from the browser. Replaced with read-only policies (writes only through the checked functions).
- Questionnaires made before this part (DEV test rows only; PROD had none) were retired, not converted.
- `@types/fhir` was not needed; the subset has its own small types in `lib/p360/questionnaire.ts`.
- Groups: each question in a group still gets its own screen (D08 one question per screen); the group heading shows
  above it.
- Publish roles: Site360 stores a PI as "Investigator" or "PI" and a Sub-Investigator as "Investigator", so a
  Sub-Investigator can also publish. Tighten later only if a client asks.
- Answers are stored by question id (FHIR linkId), not by internal row id, so they map straight to a FHIR
  QuestionnaireResponse later.

## In plain English

Today a questionnaire is a handful of rows typed straight into the database. Nobody at a site can create one, nothing
stops a live questionnaire from being changed, and skip logic ("only ask this if...") does not work.

This part gives the site team a **questionnaire library** inside Site360:
- build a questionnaire on screen (questions, answer choices, ranges, Spanish text, "only ask if"),
- or **import** one made in the free NLM form builder (lhcforms.nlm.nih.gov/formbuilder), and **export** it again,
- **preview** it on a phone-sized screen exactly as the participant will see it,
- **publish** it (PI only). A published version is frozen forever; changes make a new version.

Every questionnaire is stored in **FHIR Questionnaire** format, the international health-data standard. That keeps
our data portable to sponsors and other systems.

**My recommendation:** approve as written. One change from what I said before: we should **not** install the
smart-forms library. I checked it: it brings about 30 extra packages, including Google's Material UI look and its own
fonts. That clashes with our house design, breaks our "one question per screen" rule, and every package is something
we must validate. Instead we keep the FHIR *format* (the valuable part) and write our own small screen for the
question types diaries actually use. The NLM form builder still works with us through import.

## Decisions

| # | Decision | Why |
|---|---|---|
| P46-1 | **FHIR R4 Questionnaire JSON is the master copy** of each version (`instrument_versions.questionnaire`). The existing `instrument_items` rows are rebuilt from it by the database on every save, so the server checks keep working and the two can never drift. | Standard format; one source of truth. |
| P46-2 | **Supported subset** (enough for diaries and most PRO short forms): question types whole number, decimal, yes/no, single choice, short text, long text, information text, groups (one screen); min/max value; required; "only ask if" (`enableWhen` with =, ≠, >, <, ≥, ≤, answered; all/any); 0 to 10 slider (`itemControl` slider); Spanish via the FHIR translation extension. | Covers our item types today (pain scale, yes/no, Likert, multiple choice, numeric, free text). |
| P46-3 | **Import never drops anything silently.** A file using a feature outside the subset (scores, calculated values, multi-select, attachments, nested repeats) is refused with a plain list of what is not supported. | A half-imported questionnaire would ask different questions than the licensed original (eCOA-15). |
| P46-4 | **No smart-forms or LHC-Forms package.** Our own renderer in house design, shared by the participant diary and the staff preview, so the preview is the live screen. Only `@types/fhir` (MIT, types only, no runtime code) is added. | House design; D08 screen rules; less to validate. |
| P46-5 | **Screen rules built into the renderer** (D08): one question per screen on phones, nothing pre-selected, no auto-advance, Back allowed, progress bar, review screen before submit, questions hidden by "only ask if" are skipped and their answers cleared. | eCOA-15 (FDA/ISPOR migration guidance). |
| P46-6 | **Versions: Draft → Published → Retired.** Draft can be edited, published is frozen by a database trigger (questionnaire and its items), retired can't be given to new participants but old answers stay linked. Publish and retire need a reason and are written to `p360_audit_trail`. A test/UAT state with sign-off comes in Phase 9. | D07; Part 11 audit. |
| P46-7 | **Who can do what:** Site Coordinator and PI can create and edit drafts, import, export and preview. **Only the PI publishes or retires.** Checked in the database, not only on screen. | Investigator oversight (ICH E6(R3)); same pattern as ISF approval. |
| P46-8 | **Copyright fields** on each questionnaire: owner (or "Own / public domain"), licence reference, licence expiry, languages, estimated minutes. Publish is refused without the copyright owner; the library shows a warning 60 days before a licence expires. | D07; R06; licensed PROs (O8). |
| P46-9 | **The server checks answers against the published version**, including "only ask if": a required question is only required when it is shown, choice answers must be one of the listed choices, numbers within range. Same rules in TypeScript (for the screen) and in SQL (the real gate), with one shared set of test cases run against both. | D06: the server decides; the browser only helps. |
| P46-10 | **Ships with one sample**: a "Daily symptom diary" written by us (no licence needed), so a site can copy it and start. No licensed instruments are bundled. | Fast start without copyright risk. |
| P46-11 | **Page:** new full page `/site360/participant360/questionnaires` in the house design, linked from the Site360 sidebar ("Participant360 > Questionnaires"). | O2 recommendation (inside Site360, like the ISF). |

## Not in this part
- Study schedule (which questionnaire, how often, windows, reminders): Part 47, together with the scheduler (Phase 3).
- Safety alert rules on answers: Phase 5.
- Test/UAT state with e-signature sign-off: Phase 9.
- Answers exported as FHIR QuestionnaireResponse and CDISC: Phase 8.
- Scores, PROMIS item banks and adaptive questionnaires: later (O8).

## Steps

### 1. SQL (DEV first, then PROD) `supabase/migrations/20261222000001_part46_p360_library.sql`
- `instruments`: + `copyright_owner`, `licence_ref`, `licence_expires`, `languages text[]`, `estimated_minutes`,
  `kind` (scheduled / event), `updated_at`, soft-delete columns.
- `instrument_versions`: + `status` (draft / published / retired), `questionnaire jsonb`, `content_hash`,
  `change_note`, `created_by`, `retired_at/by`, `retire_reason`, `publish_reason`.
- `instrument_items`: + `link_id`, `enable_when jsonb`, `enable_behavior`, `item_control`, `answer_codes text[]`.
- Freeze trigger: no change to a published/retired version or its items (only the retire step itself).
- Helpers: `p360_library_can_edit(org)` (Site Coordinator, PI), `p360_library_can_publish(org)` (PI).
- Functions (authenticated, permission checked inside, audited): `p360_create_instrument`, `p360_save_draft`
  (stores the JSON, checks the subset's structure, rebuilds items), `p360_new_version` (copy of latest),
  `p360_publish_version(version, reason)`, `p360_retire_version(version, reason)`, `p360_discard_draft` (soft).
- `p360_submit_response`: add "only ask if", choice and whole-number checks (P46-9).
- RLS: staff of the organisation read their library; participants keep reading only their own versions (Part 45).
- Backfill: existing versions get FHIR JSON built from their items and status Published (PROD has none; DEV test rows).

### 2. Shared rules `lib/p360/questionnaire.ts`
zod schema for the subset, import report (unsupported features), items list, "only ask if" evaluator, answer
checks, EN/ES text, export. Used by the API, the renderer and the tests.

### 3. API `app/api/v1/p360/library/...`
List; create; save draft; import FHIR file; export FHIR file; new version; publish; retire; discard draft.

### 4. Renderer `app/participant360/_kit/Questionnaire.tsx`
Rules P46-5. The diary page switches to it; a `preview` mode is used by the library page.

### 5. Library page `app/site360/participant360/questionnaires/page.tsx`
List with status chips and licence warnings; editor (questions, choices, ranges, Spanish, "only ask if");
import/export; phone preview; publish/retire modals with reason and "What happens next". Sidebar link in Site360.

### 6. Tests
- Unit: subset parser; refused features listed; import then export gives the same JSON; a questionnaire saved
  from the NLM form builder imports; "only ask if" cases.
- Integration (DEV): published version can't change (direct SQL too); Coordinator can't publish; another org can't
  read; submit respects "only ask if"; TS and SQL agree on every shared test case; junk JSON sent straight to the
  database function is refused.
- E2E: Coordinator builds a 3-question diary with a skip rule, previews it, PI publishes; participant answers with
  the skip rule; the published version can't be edited.

## What changes and impact
- **Database:** new columns on three existing Participant360 tables and new functions; nothing removed. PROD has no
  questionnaires, so nothing to convert there.
- **Site360:** one new sidebar link and one new page. TMF360 and the ISF are untouched.
- **Participants:** the diary screen is replaced by the new renderer (same look, plus review screen and skip logic).
- **Validation:** adds requirements for Participant360's validation run (Phase 9); no TMF360 retest needed.
