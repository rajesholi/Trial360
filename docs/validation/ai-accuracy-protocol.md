# AI classification accuracy study: protocol (DD-071)

| | |
|---|---|
| Status | **Draft v0.4**, 2026-10-26. Acceptance criteria are fixed, before any run (SOP-009 §4.1). v0.2 amends §3.2 and §6 (synthetic documents) before the first run; the criteria in §4 are unchanged. v0.3 (2026-10-26, before the first run): prompt `classify-v2` adds a "not a clinical trial record" answer and a 20 % confidence floor; see §6. v0.4 (2026-10-26, before the first run): prompt `classify-v3` (Fix 6, `docs/fix6-plan.md`): the AI always gives an overall reason; record types under 20 % are kept as hidden guesses, not suggestions; at 70 % or more the top one pre-fills Document Intake. Scoring uses only the suggestions a person is shown. |
| Capability | Document classification (AI-01): top-3 record types from the study's taxonomy |
| Under test | Model `claude-opus-5-5` (the `TMF_AI_MODEL` default), prompt `classify-v3` |
| Procedure | SOP-009 Management of AI capabilities |
| Approval | System Owner; QA reviewer when appointed |

## 1. Objective
Measure how often TMF360's classification puts the correct TMF Reference Model artifact first (top-1), and among its
three suggestions (top-3), on documents that were not used to write or tune the prompt.

Classification is the only AI capability on by default (`docs/trust/ai-description.md`). The study decides:
- whether that default stays
- what customers are told about its accuracy

## 2. What is tested
The production code path, not a copy of it:
- The harness imports the exact prompt builder, output schema, token limit and post-processing used by `classify()`
  in `lib/api/ai.ts`. A unit test pins the prompt text to `classify-v3`.
- The candidate list is the artifact list that a new study gets from `seed_study_tmf_config`: TMF Reference Model
  3.3.1, enabled artifacts. It is exported once and stored with the data set (`candidates.csv`).
- Each document is classified once.

The model is stochastic. A repeatability subset of 20 documents is classified three times, and the agreement on the
top-1 answer is reported.

## 3. Data set

### 3.1 Size and coverage
At least **150 documents** covering at least **30 artifact types**, with at least **3 documents per type**. The
types are chosen as the ones filed most often in a typical drug study: zones 01, 02, 03, 04, 05, 06, 08, 09 and 10.

### 3.2 Sources, in order of preference
1. **Real public documents:** protocols, statistical analysis plans and informed consent forms posted on
   ClinicalTrials.gov, plus completed or blank regulatory forms published by FDA (1572, 3454, 3455).
2. **Public official templates, completed with fictitious data:** site logs, monitoring reports, training records
   and similar documents, built from published toolkit templates (for example the NIH clinical research toolkits).
   The data is filled in by a script, never by the model under test.
3. **Script-generated documents.** Only for types with no public template. The layout and wording are written by
   people or by rule-based templates. Generating them with the model under test is **not allowed**, because the same
   model would then be marking its own homework.

   **Amendment v0.2 (owner decision, 2026-10-16).** The rule-based templates in `scripts/ai-eval/synthetic.mjs` were
   written with an AI coding assistant from the same model family as the classifier. No model generates content at
   build time: text is fixed in the script, and names, dates and numbers come from fixed pools by a seeded rule.

   Because of the shared model family, these documents are tagged `origin=synthetic`. The report also gives top-1 and
   top-3 accuracy without them. The pass decision (§4) uses the full standard set.

### 3.3 Contents and variants
- No personal data from real people. Public documents are used as published.
- Variants are included on purpose, because real TMFs contain them:
  - scans (rasterised PDF pages)
  - multi-document files
  - documents in another language (at least 5)
- Each variant is tagged, so its accuracy is reported separately.

### 3.4 Labels and integrity
- **Labels.** Each document has one correct artifact number (Reference Model 3.3.1). The label is set by one person
  and checked by a second. Disagreements are resolved before the run and recorded.
- **Ambiguous documents.** Where two artifacts are genuinely both acceptable (a document the Reference Model files
  under either), the label lists both. A hit on either counts as correct. Such documents are capped at 10 % of the
  set.
- **Data-set integrity.** `docs/validation/ai-eval/manifest.csv` lists every file with:
  - its SHA-256
  - the source (URL or template)
  - the label(s)
  - the variant tags
  - who labelled and who checked it

  The files themselves are stored outside git. The harness refuses to run if any hash differs.

## 4. Acceptance criteria (fixed before the first run)

| Measure | Criterion |
|---|---|
| Top-3 accuracy, whole set | **≥ 90 %**, and the lower bound of its 95 % Wilson interval ≥ 85 % |
| Top-1 accuracy, whole set | **≥ 80 %** |
| No artifact type with ≥ 5 documents | below 60 % top-3 |
| Answers outside the study's taxonomy | 0 (enforced by the code; checked) |
| Repeatability (top-1 agreement, 3 runs × 20 documents) | ≥ 90 % |

Variants (scans, multi-document files, other languages) are reported separately and are not part of the pass
criteria. The release note states how they performed.

If the criteria are not met, classification is switched **off by default** for new organisations under SOP-003, and
DD-071 states the measured figures. The prompt is not changed and re-run against the same set until it passes: tuning
on the test set would invalidate it. A new prompt version needs a fresh held-out set, or a held-out part of this one
that was never looked at.

## 5. Procedure
1. Build the data set and the manifest; second-person label check (§3).
2. Export `candidates.csv` from a freshly seeded DEV study.
3. Run `AI_EVAL=1 npx vitest run --project ai-eval`. This writes `docs/validation/ai-eval/results-<date>.csv`, with
   one row per document: the label, the three suggestions with confidence, hit@1, hit@3, and the model version
   returned. It also writes `report-<date>.md`.
4. Review the misses: for each one, record whether the label was wrong (correct it only with a documented reason,
   and report the change) or the model was wrong.
5. Approve or reject against §4. Update DD-071, `ai-description.md` and, if needed, the default switch.

## 6. Reporting
The report includes:
- the overall top-1 and top-3 accuracy with 95 % Wilson intervals
- per-artifact results
- per-variant results
- the confusion pairs (which artifact was mistaken for which)
- calibration: accuracy per confidence band (0–49, 50–79, 80–100), so users know what a confidence value means
- the repeatability figure
- the failure modes: refusals, oversized files, timeouts
- the top-1 and top-3 accuracy without `origin=synthetic` documents (amendment v0.2)
- how many trial documents were wrongly judged "not a trial record" (recorded as a miss with that reason; amendment v0.3)
- how many documents got "no clear match" (nothing at 20 % or more), and the top-1 accuracy of results at 70 % or
  more, which pre-fill the artifact: this tests the 20 % and 70 % cut-offs (amendment v0.4)
- **planned (Fix 1):** Word, text and image files are now classified too, read as text or as a one-page PDF. They
  are added to the data set as a separately reported variant (`variant=non_pdf`) and are not part of the §4
  pass criteria

**Data set as built (2026-10-16):** 187 documents, 160 of them standard, covering 36 artifact types; 30 types have
at least 3 standard documents. Origin of the standard documents:
- 42 real (ClinicalTrials.gov)
- 14 completed public templates (NIH)
- 104 synthetic

Variants:
- 6 multi-document files
- 16 published templates
- 5 documents in other languages

Ten standard documents (6 %) have more than one acceptable label. No scanned variant is included: rasterising pages
needs tooling not available in this environment, and the report states this.

## 7. Re-run triggers
Any change of model, model version or prompt version (SOP-009 §4.2). The production model alias is pinned in the
report, using the model version the API returns.
