# Part 41 — Stable internal record-type IDs everywhere (RM-01)

- **Phase 1 (41a)** live 2026-10-22: migration `20261204000001_part41a_taxonomy_resolver`,
  `tests/integration/part41.test.ts` (failed 2/4 before the fix, 4/4 after).
- **Phases 2 and 4 (41b)** built 2026-10-22: migration `20261205000001_part41b_taxonomy_ids`, `tests/integration/part41b.test.ts`.
  12 tables carry `taxonomy_artifact_id`, filled by the `a0_link_taxonomy` trigger (study's pinned version, else the
  active model), backfilled with audit (Q2) including closed studies (Q3). The trigger also replaces any directly
  written id, which is the Phase 4 lock (number and id cannot disagree). Import items in filed, cancelled or checked
  batches keep no id: their guard freezes them and a change would send a checked batch back to draft.
- **Phase 3 (readers) paused: design question D198 below.**

## D198 — which id should matching use? (found 2026-10-22, owner decision needed)
`taxonomy_artifacts.id` is **per version**: the same record type has a different row in each reference-model version.
Today 13 database functions match by number (`match_placeholders`, `placeholders_match_existing`, `evaluate_study`,
`file_plan_for`, `metadata_gaps`, `org_document_type_apply`, `generate_placeholders`, `story_expect`,
`reclassify_document`, `accept_import`, `run_import_dry_run`, `file_intake_item`, `install_device_pack`), which works
across versions. Switching them to the per-version id would break:
- organisation configuration (file plan, field rules, document types, plan template), which is resolved in the active
  version, for any study still pinned to an older version; and
- placeholder and Health matching after a taxonomy migration, where filed documents keep their old-version id
  (mapped through `document_taxonomy_map`) and new rows get new-version ids.

Options:
- **A (recommended): match on the reference model's own Unique ID** (`taxonomy_artifacts.unique_id`, the DIA RM's stable
  identifier, unchanged across versions), exposed as a generated `record_type_uid` next to `taxonomy_artifact_id`.
  Matching survives renumbering and migrations. Checked 2026-10-22 on PROD: all 250 artifacts of the active TMF
  Reference Model have a unique_id, all distinct. Still to confirm when the next RM version is loaded: the same record
  type keeps its unique_id.
- **B:** match on the per-version id, translating through `taxonomy_version_mappings` wherever two versions meet. Correct
  but every matcher needs the mapping join; more code, more risk.
- **C:** keep matching by number (today's behaviour) and treat RM-01 as met by the stored, locked id. Least work; does not
  meet the letter of RM-01 ("never external numbering").

Requirement: RM-01 (Must) "Stable internal record-type IDs. All application data (artifacts, placeholders, workflows,
permissions, risk rules) references internal IDs, never external numbering such as 01.01.11."
Status today: **Partial**. `documents` and `tmf_config` carry `taxonomy_artifact_id`; everything else keys on
`artifact_num`. Written 2026-10-22 for the owner's decision before any code changes.

## Inventory (DEV, 2026-10-22)
- **TMF360 tables keyed only on `artifact_num` (15):** placeholders, intake_items, findings, file_plan_steps,
  plan_template_items, artifact_field_rules, document_templates, org_document_types, sign_requests, document_queries,
  document_validations, import_items, expected_documents (legacy, closed), document_exchanges (Part 10, on hold),
  taxonomy_artifacts (the number is its own attribute; it is the ID source, no change).
- **Out of scope:** isf_documents, isf_artifact_config (ISF/Site360, independent product; Rule 2).
- **Readers:** 86 files in app/ and lib/ (529 references); 50 database functions (placeholder generation, Health rules
  in `evaluate_study`, file plan, filing, risk events, navigator view, reports, exports).
- **PROD volume:** 24 documents, 8 intake items, 2 placeholders, 18 findings, so a backfill there is small.

## Problem found while sizing
`taxonomy_artifact_for(artifact_num)` (used by `documents_link_taxonomy`) resolves against the **active**
reference-model version, not the version the study is pinned to (`studies.taxonomy_version_id`, Part 14f). For a
study pinned to an older version, a new document can be linked to the wrong version's artifact row. Phase 1 fixes this
first; it is a correctness issue regardless of RM-01.

## Decisions to take (owner)
- **Q1 Order.** Recommended: Phase 1 (fix the resolver) as a small release on its own, then Phases 2–4.
- **Q2 Audit of the backfill.** Recommended: the backfill writes ordinary audit rows (honest record of the change;
  PROD volume is small). Alternative: one summary audit row per table (needs a session flag in `structure_audit`).
- **Q3 Closed studies.** Recommended: the backfill runs with the existing `app.study_lifecycle` bypass, because adding an
  ID that the record already implies changes no content. The change-control entry must say so.

## Phases
1. **Resolver.** `taxonomy_artifact_for(p_artifact_num, p_study uuid)` resolves within the study's pinned version
   (fallback: active version for org-level rows). `documents_link_taxonomy` passes the study. Test: a study pinned to
   version A still links to A after version B becomes active.
2. **Columns + sync (additive).** Add `taxonomy_artifact_id uuid references taxonomy_artifacts(id)` to the 12 live tables
   above; one shared trigger keeps it in step with `artifact_num` on insert/change; backfill; IQ checks for the column,
   FK and trigger. No reader changes; nothing visible changes.
3. **Readers switch, one area per release.** Database functions first (evaluate_study, placeholder generation, file plan,
   risk), then API (lib/api), then screens. Each area: join on the ID, keep showing the number as a label. Full
   integration + e2e suites per area, because these are the GxP workflows.
4. **Lock.** `artifact_num` becomes a display copy: a guard rejects rows whose number and ID disagree; RM-01 → Built.

## Effort and risk
Phase 1: ~half a day. Phase 2: ~1 day. Phase 3: several days (largest; touches QC, filing, Health, risk, export).
Phase 4: ~half a day. Main risk is Phase 3 regressions in validated workflows → each area is its own release with
OQ re-run of the affected suites.

## Verification
Per phase: new integration tests (`tests/integration/part41*.test.ts`), the full integration suite, IQ on DEV then PROD.
