# Participant360 go-live gates

Phase 9 of `docs/participant360/plan.md` (D02, O4). Part 54. Last checked: 2026-11-26.

Participant360's features are live on trial360os.com. **Real participants may use it only when every gate below is
Done.** Until then, use demo and synthetic data only (owner decision O4). "Validated for primary endpoints" is
claimed only after G1 to G3 pass on the release in use and the study's own UAT (G8) is signed (D02).

| # | Gate | Who | State | Evidence |
|---|---|---|---|---|
| G1 | OQ run of the Participant360 test files passes on the release in use | Build | **Done 2026-11-27**: PASS, 274 of 274 tests on the live code (website layout, 1865239); re-run after every release | `docs/participant360/validation/oq-report-*.md` (`node scripts/oq-run.mjs --set participant360`) |
| G2 | Every Must requirement is verified by a test, or its gap is written down and accepted | Build, then QA review | 45 of 48 verified, 0 partial, 3 not built (none of the 3 is a Must: devices, SDTM export, SMS) | `traceability-matrix.md` (`node scripts/traceability.mjs --set participant360`) |
| G3 | Browser (end-to-end) scripts pass on the release in use | Build | **Done 2026-11-26**: all passed on DEV | `tests/e2e/p360-*.mjs`, `tests/e2e/site360-participant-status.mjs`; results listed in the OQ report |
| G4 | Participant privacy notice (English and Spanish) and the data processing terms with each site | Owner, with legal review | **Open.** Draft notice: `privacy-notice-draft.md` | Signed terms; approved notice text |
| G5 | Accessibility review of the participant portal against WCAG 2.2 AA (text size, contrast, keyboard, screen reader) | Build | **Done 2026-11-26**: 12 findings fixed; 0 findings on 34 screens in English and Spanish | `accessibility-review-2026-11-26.md` (`A11Y=1 node tests/e2e/p360-irb-pack.mjs`) (PTP-44) |
| G6 | HIPAA business associate agreements with the hosting and email vendors (Supabase HIPAA add-on, Vercel, Resend) before any US identifiable participant data | Owner | **Open** (O4) | Signed BAAs |
| G7 | IRB/ethics pack: every participant-facing screen and message, in each language | Build makes it; site submits | **Generated 2026-11-27** (58 items: 26 screens incl. guide, website layout and adaptive questionnaire, and 3 emails, each in English and Spanish); waits for the site to submit with its consent form. Re-run after any participant screen change | Screenshot folder + index |
| G8 | Study-level UAT: the study's questionnaires, schedule, alert rules and reminder settings tested by the site and signed before the first participant | Site (per study) | Per study | UAT record in the study's ISF |
| G9 | 15-minute sending job can call the app: `CRON_SECRET` stored in Supabase Vault (safety alert and reminder emails) | Owner | **Open** | Job run history shows sends |
| G10 | Licence for each questionnaire confirmed (copyright owner and terms recorded at publish, D07) | Site (per study) | Per study | Library record |
| G11 | Database point-in-time recovery switched on, and a restore drill done | Owner | **Open** | `docs/validation/restore-drill-runbook.md` record |
| G12 | Before any site switches on AI pre-visit briefs for real participants: Anthropic zero-data-retention or HIPAA-eligible terms in place (O7). The switch asks the Investigator to confirm this | Owner | **Open** | Signed terms; AI switch audit entry |

## Why these gates

- G1 to G3: FDA 21 CFR Part 11 and the eCOA validation guidance expect documented testing against requirements before
  use (eCOA-18). The URS, matrix and OQ report are that record.
- G4, G6: participant answers are health data. A privacy notice and processing terms are needed before collection;
  BAAs are needed under HIPAA for US identifiable data.
- G5, G7: the ethics committee reviews what participants see; participants need screens they can use (D22).
- G8, G10: each study is different; the site confirms its own build (D02, D07).
- G9: without it, alert and reminder emails are queued but not sent (safety alerts still show on the site's Alerts
  page).
- G11: participant data can't be re-collected; recovery must be proven.
