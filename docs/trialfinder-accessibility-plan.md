# TrialFinder: making it accessible to the public

Page: `public/trialfinder360.html` (static, no database, no stored personal data).
Goal: anyone can use it, understand it and find it, without adding stored personal data.

## Baseline (2026-10-23, live page)

| Area | Finding |
|---|---|
| axe WCAG 2.2 AA scan | 153 contrast failures from 6 colours (white on orange button 3.4:1) |
| Touch targets | 76 controls under 24px |
| Keyboard | No skip link; search inputs had no visible focus ring |
| Plain language | Card summaries are raw registry text (~grade 22) |
| Misspellings | "astma" finds 4 studies, "asthma" 590 |
| Spanish | "cancer de mama" finds 7; no Spanish UI |
| Lay terms | Fine ("heart attack" 2,037; "memory loss" 331) |
| Search engines / sharing | No canonical, Open Graph or structured data |

## Phase 1: remove barriers (done 2026-10-23)

- Contrast: `--ink-faint` #8F928C → #666963, `--green` #2F7F52 → #276B45,
  `--orange` #F1590F → #C2410C, `--orange-dark` #C7460A → #9A3412 (main page and the new-tab sub-pages).
- 24px minimum tap height on small links and buttons (WCAG 2.5.8).
- "Skip to results" link; visible focus ring on every control and the search fields.
- "Did you mean …?" spelling help from `clinicaltrials.gov/api/int/suggest` (undocumented: 2.5s timeout,
  any failure means no suggestion). Shown only when a suggestion doesn't start with the typed text.
- Canonical URL, Open Graph / Twitter tags, `images/trialfinder-og.png`, WebApplication JSON-LD.
- Result after: axe 0 violations, 0 controls under 24px.

## Phase 2: understanding, no AI (done 2026-10-23)

- Tap-to-explain glossary (`GLOSSARY` in the page) for 20 terms: phases, statuses, interventional,
  observational, randomised, crossover, single group, placebo, sham, blinded, open-label, healthy volunteers,
  study size, eligibility. Written once by us; phase sizes follow the FDA's description of the development steps.
  Opens inline under the term in the same card or filter group (reading order stays right for screen readers);
  tap again, × or Escape closes it and returns focus to the term.
- "What taking part involves" on each card, built only from structured fields: study type and intervention
  types, allocation / intervention model, placebo or sham arm, participant masking, healthy volunteers, enrolment.
  The registry has no structured visit count or per-person duration, so those are not shown.
- One-line explanation of inclusion and exclusion criteria above the eligibility text.
- Result: axe 0 violations with every panel open, 0 controls under 24px.

## Phase 3: AI plain-language summaries (deferred)

- Claude rewrite at ~grade 6, labelled "Simplified by AI, check the original", original one tap away,
  cached per NCT ID via a server route.
- Get regulatory advice first: under FDA recruitment guidance, a directory repeating basic registry facts is fine;
  reworded text moves toward recruitment material.

## Phase 4a: Spanish (done 2026-10-24)

- Español / English switch in the header. `?lang=es` wins and is remembered; otherwise the saved choice; otherwise
  a Spanish browser gets Spanish. hreflang alternates; canonical switches to `?lang=es` in Spanish.
- One `ES` dictionary keyed by the English text: static HTML is swapped on load (`translateDom`), generated text
  goes through `t()`. The two new-tab pages get the dictionary too; the Ask page matches Spanish questions.
  Study cards are translated explicitly, never by DOM walking, so registry text is never altered.
- `CONDITIONS_ES`: ~100 Spanish condition names searched in English, in either language.
- Study details (titles, summaries, criteria, places) stay in English; a note says so.
- Needs review by a native Spanish speaker, ideally with clinical background (`ES`, `GLOSSARY_ES`).

## Phase 4b: condition pages (done 2026-10-24)

- `/trials` (index by body system) and `/trials/[condition]` for 40 conditions (`lib/trialConditions.ts`).
- Server-rendered on first visit, refreshed daily (`revalidate = 86400`), from `lib/trialRegistry.ts`:
  exact recruiting total; U.S. sites, healthy volunteers, top states and countries, and study types counted
  from up to 3,000 studies (the page says so when there are more); 8 most recently updated studies.
- Same search term as TrialFinder, so every number links to matching TrialFinder results. No per-condition
  medical text, so nothing needs clinical review. A registry outage leaves the search form and links working.
- In the sitemap; linked from TrialFinder's hero and footer. English only for now.

## Not doing

- Email alerts for new trials: would store members of the public's emails and health interests.
