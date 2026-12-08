# SOP-009 Management of AI capabilities

| | |
|---|---|
| Version | 0.2 draft, 2026-12-03 (adds the Trinity assistant, §2.1; chat measures in §4.1 and §4.3) |
| Owner | System Owner |
| Approver | QA reviewer |
| Builds on | `docs/trust/ai-description.md`, `docs/part12-plan.md` |

## 1. Purpose
Makes sure the AI capabilities in TMF360 are evaluated before use, controlled when changed, and monitored in use.
The capabilities are classification, metadata extraction, pre-QC checks, summaries and OCR, and the Trinity
assistant (chat, inspection simulation, protocol profile, and Trinity on the public website). People stay
responsible for every record decision.

## 2. Scope
- The AI capabilities of TMF360, including every Trinity feature in §2.1.
- The model and prompt versions Trial360 sets, including the model settings named in SOP-003 §2.

### 2.1 Trinity: context of use and risk
Risk follows the FDA–EMA principle of a clear context of use and proportionate, risk-based validation. "Model
influence" is how much the output shapes a decision; "consequence" is the harm if the output is wrong.

| Feature | Context of use (what it answers, for whom) | A person must | It must never | Influence / consequence | Risk |
|---|---|---|---|---|---|
| Trinity chat (/trinity) | Questions about one study's TMF from its own team, answered with read-only look-ups run as the user and cited records ([R#]) | Check the cited record before acting | File, approve, reject, delete or change anything; use records the user cannot open | Low / low (advice only; every fact links to its record) | **Low** |
| Inspection simulation | Preparation: how the study's Final records would answer the organisation's inspection questions | Treat the score as preparation, not an inspection outcome; review each verdict | Count a Pass without a cited Final record (changed to Fail by rule); be edited after the run | Medium / medium (a high score could give false comfort) | **Medium** |
| Protocol profile | Key protocol facts read from a protocol in the Study Vault | Check the profile against the protocol | Overwrite a record; guess a value the protocol does not state | Medium / medium (shown on other screens) | **Medium** |
| Trinity on the website | Product and sales questions from visitors, answered only from the approved product summary and due-diligence answers | (Visitor) book a demo or talk to sales for anything binding | See customer data; promise features, prices or dates not in the approved answers | Low / low (public information only) | **Low** |
| Trinity tasks: chase missing documents (Part 63a, switch `trinity_agent`, off by default) | Drafts requests to directory contacts for overdue expected records of one study, for a person with edit_study to review | Review each proposal (records, recipient, message) and confirm or reject it; the email goes out in their name | Send, file or change anything without a confirm; use a recipient or record outside the code-built allow-lists; put links or addresses in a message | Medium / medium (an email leaves the company, but only after a person confirms) | **Medium** |
| Source document AI draft (Site360, Part 68c, prompt `srcdoc-v1`, per-site switch `source_documents`, off by default) | A first draft of a study's visit worksheets (visits, windows, assessments, fields, each with the protocol pages) from the protocol filed in the site's ISF, for site staff who build source documents | Check every AI-marked item against the protocol pages shown (the PI can't approve until all are checked); the PI approves with a password re-check | Approve, print or file anything; invent a visit, window or assessment (gaps go to a "to check" list); read participant records | Medium / medium (a wrong worksheet could miss a protocol procedure, but a person checks each item and the PI approves before use) | **Medium** |

Controls common to all four: server-side calls only; per-organisation switch (`trinity`); monthly AI limit per
organisation, set only by the Trial360 team (AI cost and limits are internal: clients see only whether Trinity is
available, never money or tokens; every limit change is kept with its reason in `trinity_budget_changes`), and
per-user rate limits; document and Study Vault text treated as data, never as instructions;
every output stored with model and prompt version; chat answers can only be appended, never changed.
New Trinity capabilities (for example the Part 63 agent skills) get their own row here before release.
The source document AI draft uses the same monthly AI limit and internal cost log (`trinity_usage`, kind
`source_docs`), a limit of 10 drafts per site per day, and an append-only log of each draft with the protocol file's
hash (`visit_plan_ai_drafts`). Release gate: the evaluation in `docs/part68-plan.md` (68c) must pass before the switch
is turned on for a client site.

The AI coding assistant used in development is covered by SOP-003 §4 step 5, not here.

## 3. Principles (built into the product)
- AI output is a recommendation, never record content, until a person accepts it.
- Each recommendation stores:
  - the model and its version
  - the prompt version
  - the confidence
  - the evidence
  - the hash of the file it was made from
  - the person's decision (AI-06)
- Each capability has its own switch per organisation. Switching one requires a reason and is audited. The full
  workflow works with all AI switched off (AI-07).
- AI reads only what the requesting user may read (AZB-08).

## 4. Procedure

### 4.1 Evaluate before use
1. **Evaluate before use.** Before a capability is offered for production use, and for each new model or prompt
   version, run an accuracy study on a held-out set of documents that were not used to write the prompts. Record:
   - the data set: size, document types, sources, and how the reference answers were set (two people, with
     disagreements resolved)
   - per-capability measures:
     - classification: top-1 and top-3 accuracy
     - extraction: field-level precision and recall
     - pre-QC: sensitivity and specificity per check
     - Trinity chat: share of answers that contain the expected facts, share of facts with a correct citation,
       and refusal on every red-team case (hidden instructions in documents, other organisations' data, requests to
       act); each question run 3 times
     - inspection simulation: agreement of verdicts with reference verdicts set by a reviewer
     - Trinity on the website: correct answers, honesty about features that are planned or not available, refusal
       of off-topic and manipulation attempts
   - for Trinity, the study follows the FDA credibility steps (question, context of use, model risk, plan, run,
     document, decide) and the expected answers are set by a TMF domain expert, not by the developer
   - the acceptance criteria, set **before** the run
   - the result, the known failure modes, and the approval

### 4.2 Defaults and changes
2. **Defaults.** A capability is on by default for new organisations only if its current version passed the study.
   Until the first study is approved, customers are told that AI suggestions are unvalidated aids. They may switch
   AI off.
3. **Change.** A model or prompt change is a change under SOP-003, with validation impact **Re-test** for
   customers that use the capability. It ships only after the study in step 1 passes for the new version. The
   release note names the old and new versions.

### 4.3 Monitor and act
4. **Monitoring.** Each quarter, review the recommendation log of each organisation that uses AI, aggregated with
   no record content:
   - how often a suggestion was accepted, modified or rejected
   - pre-QC flags dismissed

   A drop of more than 10 percentage points in the acceptance rate, against the study result, triggers an
   investigation (SOP-004).

   For Trinity, review each quarter (aggregated, no record content): thumbs-down rate, share of "could not find it
   in the TMF" answers, answers with look-ups but no citation, cost and time per answer, and inspection runs per
   study. A thumbs-down rate above 20 %, or any answer found to use data the user could not open, triggers an
   investigation (SOP-004). The evaluation in §4.1 is repeated at least every 6 months, because the vendor may
   update a model.
5. **Suspension.** If AI output is found to be systematically wrong, the System Owner may tell customers to switch
   the capability off, and may change its default to off for new organisations, under the emergency route of
   SOP-003.

## 5. Records produced
Accuracy study reports per capability and version; quarterly monitoring records; change records for model or prompt
changes.

## 6. References
EU GMP Annex 11 §4 (risk-based validation); EU GMP draft Annex 22 (artificial intelligence); FDA draft guidance on
AI to support regulatory decision-making (2025, credibility assessment steps), as guidance; FDA–EMA Guiding
principles of good AI practice in drug development (January 2026); ISPE GAMP Guide: Artificial Intelligence
(July 2025); OWASP Top 10 for LLM Applications (2025). Background and gap list: `docs/trinity-ai/`.
