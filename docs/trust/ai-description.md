# TMF360 — AI capabilities: description and controls

| | |
|---|---|
| Status | **Draft** for system owner review. Prepared 2026-10-12 |
| Related | Part 12 plan (`docs/part12-plan.md`), vendor risk assessment (Anthropic row), question bank DD-070 to DD-072 |

## Engine
Anthropic Claude (model set per deployment; default `claude-opus-5-5`), called only from the TMF360 server. Browsers
and inspectors never call the AI service. Duplicate detection does not use the AI model (text comparison on our
server).

## Capabilities and defaults

| Capability | What it does | Default | Data sent to the AI service |
|---|---|---|---|
| Document classification | Up to 3 record types from the study's taxonomy, with confidence and evidence; says when a file is not a clinical trial record or fits no type clearly | **On** | Text of the file being classified |
| Metadata extraction | Title, version, dates, site, investigator, signatures present, with the page each came from | Off | Text of the file |
| Pre-QC checks | Flags unsigned pages, missing dates, blank or missing pages, illegible scans, several documents in one file, type/content mismatch | Off | Text of the file |
| Content duplicate detection | Near-duplicates among the study's Final documents of the same type | Off | None (computed on our server) |
| Document summary | Short summary in the viewer, with page references | Off | Text of the file |
| OCR for scans | Reads text of scanned PDFs and images without a text layer, for search and for Trinity's page citations | **On** (since 2026-12-05) | Page images of the file |

Each capability is switched on or off per organisation by an administrator, with a reason that is audited
(AI-07). Inspection Mode never uses AI unless explicitly enabled for a session (INS-05).

## Trinity, the TMF assistant (added 2026-12-03)
Context of use and risk rating per feature: SOP-009 §2.1. Requirements TRN-01 to TRN-07.

| Feature | What it does | Default | Data sent to the AI service |
|---|---|---|---|
| Trinity chat | Answers the study team's questions about one study's TMF. It looks facts up itself with read-only tools that run as the signed-in user, so it never sees more than that person could open, and cites each fact as a link to its record; a fact from a PDF or a scan links to the exact page, and the page number comes from our server, never from the model | On (switch `trinity`) | The question, the recent conversation, and the records and document text the look-ups return |
| Inspection simulation | Checks the organisation's inspection questions against the study's Final records; the score is counted from the verdicts by rule, and a Pass without a cited Final record becomes Fail | On, run by quality roles only | The record index, open findings, protocol profile and short Study Vault extracts |
| Protocol profile | Reads key facts (protocol number, title, phase, product, countries) from a protocol added to the Study Vault | On | The protocol PDF |
| Trinity on the website | Answers visitors' product questions from the approved product summary and due-diligence answers only | On (public) | The visitor's questions; no customer data |

Trinity only advises. It cannot file, approve, reject, delete or change a record; a file dropped in the chat goes to
Document Intake like any other. Its answers are stored with model, prompt version, look-ups, cited sources and cost,
and can only be added to, never edited (TRN-02). Document and Study Vault text is passed to the model as data,
never as instructions (TRN-06). Each organisation has a monthly Trinity limit (default USD 50) and each user a rate
limit. Accuracy evaluation for Trinity and OCR follows SOP-009 §4.1: first results 2026-12-06 in
`docs/validation/ai-evaluation-report-2026-12-06.md` (chat 97 % correct, 100 % cited and safe; provisional until a TMF
domain expert reviews the expected answers).

## Controls
- **Suggestions, not records.** Every output is stored as a recommendation record with model, model version,
  prompt version, confidence, evidence and the hash of the file it was made from (AI-06, DI-10). Nothing becomes
  record content until a person accepts it; the decision is recorded (REG-16).
- **Human in the loop.** Classification and extracted metadata pre-fill Document Intake; the user confirms. Pre-QC
  flags are shown to the QC reviewer, who decides.
- **Classification cut-offs.** A record type is suggested only at 20 % confidence or more; at 70 % or more the top one
  pre-fills the artifact, marked "Filled by AI, check before filing", and the user can change it. Under 20 %, or when
  the AI says the file is not a clinical trial record, no record type is suggested: a note gives the reason and the
  weak guesses stay behind a link. Filing against that warning needs the user's reason, which is kept with the AI
  decision record. Bulk filing skips such items.
- **Classification on receipt.** Files received by a study's intake email address or the ingest API are classified
  automatically when the switch is on; the result records "automatic on receipt (email / API)" instead of a
  person. PDFs, images (sent as a one-page PDF), Word .docx and text files (sent as their text, so evidence has a
  quote but no page) and, when the document converter is set up, older Office files are read. Other types get no
  suggestion. Accuracy is measured on PDFs; the page tells users to check other file types with extra care.
- **Full workflow without AI.** Every process works with all capabilities switched off.
- **Data protection.** Server-side calls only; data use and retention follow Anthropic's standard commercial API
  terms (no zero-data-retention agreement is known to be in place; the owner is to confirm and file the terms in the
  vendor risk assessment). Customers that must not send document text to an AI service
  switch the capabilities off.

## Accuracy
Not yet published. Method (planned, question bank DD-071): a held-out set of labelled documents per capability,
reporting top-1 and top-3 accuracy for classification and field-level precision and recall for extraction, repeated
for each model or prompt version before it is used in production.

## Costs
AI usage costs, if any, are stated in the price schedule (owner action, DD-072).

## Approval

| Role | Name | Signature | Date |
|---|---|---|---|
| System owner | | | |
