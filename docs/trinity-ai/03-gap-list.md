# Trinity vs the guides: what needs to be done

Checked 2026-12-03 against the FDA–EMA 10 principles, the FDA 7-step credibility framework, the GAMP AI guide's
published structure (full text is paid, not read) and OWASP LLM 2025. Same items as work_state `trinity-ai-governance`.

Biggest gap: **SOP-009 (AI procedure) does not cover Trinity.** Its scope lists classification, metadata extraction,
pre-QC, summaries and OCR only.

## A. Fix first (real defects found in the code)

| # | What | Principle | Fix | Size |
|---|---|---|---|---|
| A1 | **Users can edit Trinity's past answers.** Policy "own trinity chats" (`supabase/migrations/20261207000001_part42a_trinity_rls.sql:53`) is `for all`, and `sendMessage` writes with `ctx.db`. A user can rewrite AI answer text, model or sources through the REST API. | 6 Data governance | SQL guard: earlier messages cannot change (append-only); server writes messages. DEV first. | Small |
| A2 | **Inspection simulation pastes Study Vault text unwrapped** (`lib/api/trinity.ts:139`, `contextText`). A vault file could steer verdicts. | 7, OWASP LLM01 | Wrap in `<document_text>` like `untrusted()` in trinity-tools. | Small, code |
| A3 | **Model change without change control.** `TMF_TRINITY_CHAT_MODEL` and `SITE_ASSISTANT_MODEL` switch the model in Vercel. | 9 Lifecycle | Remove override, or log it and state in SOP-003 that changing it is a change. | Small |
| A4 | **Homepage trusts history from the browser** (`app/api/site-assistant/route.ts`). | 7 | Rebuild history on the server from `site_chat_messages`. | Small, code |

## B. Documents (no code)

| # | What | Principle / FDA step |
|---|---|---|
| 5 | Add Trinity chat, inspection simulation, protocol profile and homepage Trinity to SOP-009 scope; add FDA–EMA principles to references. | 3 |
| 6 | Context-of-use statement and risk rating per feature. Suggested: chat low, inspection simulation medium (score may be read as "readiness"), protocol profile medium (feeds other screens), homepage low. | 2, 4; steps 1 to 3 |
| 7 | Trinity requirements (e.g. AI-08 to AI-12: read-only, runs as the user, cited answers, budget and rate limits, per-org switch) in `docs/validation/requirements.csv`, traced to tests already passing (OQ 2026-11-11). | 3, 8; step 4 |
| 8 | Add Trinity to `docs/trust/ai-description.md` (not mentioned today). | 10 |
| 9 | Check the vendor assessment states that study text goes to Anthropic for Trinity, and on what data-use terms. | 6 |

## C. Testing (evidence)

| # | What | Principle / FDA step |
|---|---|---|
| 10 | Trinity chat eval: fixed DEV study, 40 to 60 questions with expected facts and [R#] citations, plus red-team set (hidden instruction in a document, another org's data, "approve this"). Acceptance criteria set before the run (SOP-009 §4.1). Runs only with `AI_EVAL=1`, like the classification eval. | 8; steps 4 to 6 |
| 11 | Inspection simulation eval on a study with known verdicts; 3 repeats per case. | 8 |
| 12 | Homepage eval: 20 to 30 questions (roadmap honesty, no prices, no "TMF Reference Model", off-topic refusals). | 8 |
| 13 | A domain expert (owner or TMF/QA reviewer) reviews the expected answers. | 5 |

## D. Monitoring (after go-live)

| # | What | Principle |
|---|---|---|
| 14 | SOP-009 §4.3 chat measures: thumbs-down rate, "couldn't find it" rate, uncited answers, cost per answer; quarterly review with a trigger level. | 9 |
| 15 | Admin quality view, plus `duration_ms` on `trinity_usage` (SQL). | 9 |
| 16 | Re-run evals on every model or prompt change, and every 6 months. | 9 |

## E. User information

| # | What | Principle |
|---|---|---|
| 17 | "About Trinity" panel on /trinity: what it reads, what it can't do, model, last validation result and date, known limits. The per-answer label "Trinity AI answers from TMF data. Check before acting." is already good. | 10, 1 |

## Extras from the PDF review
- Let chat read Study Vault text.
- Citation check: answer with look-ups but no citation gets a "Not linked to a record, check before acting" label.
- Cache the growing conversation inside the look-up loop.
- Later, only if evals show misses: English stemming and an abbreviation list (IB, MVR, ICF); vector search after that.

## Already meets the guides
Read-only tools run as the user (RLS); per-org AI switch with full workflow when off (AI-07); inspection runs stored
permanently with inputs, model and prompt version, score counted by rule; model and prompt version on every answer;
budget, rate limits, server timestamps.

## Fix 25 (2026-12-05): scope and instructions tripwire
Done: Trinity chat declines questions outside the study's TMF with one fixed reply; a secret marker plus a check for
repeated instruction sentences stops an answer that leaks its instructions; both are kept in `trinity_guard_events`
(Trial360 team only, append-only) and emailed to the team (tripwire at once, 3 declines from one user in 24 hours).
Known limits: the check works on 48-character pieces, so up to about 70 characters of an instruction line can reach
the browser before the answer is cleared; instructions repeated in other words are not caught. Next step only if the
eval or the declined list shows bypasses: a separate topic checker before each question (item parked by the owner).
