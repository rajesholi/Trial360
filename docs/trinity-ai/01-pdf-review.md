# Review: "The 7-layer glass tower" PDF vs Trinity

Source: `company-ai-layers.pdf` (@backendlore, 18 pages). It describes how a company builds an internal AI assistant in
layers: L0 LLM API, L1 system prompt, L2 RAG, L3 MCP tools, L4 RBAC + OAuth, L5 guardrails, L6 cache + router,
L7 observability + evals.

## Trinity layer by layer (as of 2026-12-03)

| Layer | In-product Trinity (/trinity) | Homepage Trinity |
|---|---|---|
| L1 System prompt | Done. Versioned (`trinity-chat-v3`), stored on every answer, no secrets, cached (`lib/api/trinity.ts` CHAT_RULES). | Done. Scoped to sales, cached (`lib/siteAssistant.ts`). |
| L2 RAG | Partly. Agentic look-ups with tools, answers cite [R3]. Search is keyword only (Postgres full text, 'simple' config, no stemming). Chat cannot read Study Vault text (tools only search TMF records). | Fine. Whole knowledge base (31 KB) in the prompt. |
| L3 Tools | Done. 7 narrow read-only tools, zod-checked inputs, max 8 look-ups (`lib/api/trinity-tools.ts`). No write tools by design (D207). | n/a |
| L4 Permissions | Strongest part. Every tool runs as the signed-in user (`ctx.db`), RLS decides what Trinity sees. Chats private. | Public data only. |
| L5 Guardrails | Mostly. Document text wrapped as data; no way to send data out (plain-text rendering, links only to known records); rate limits; budget. Missing: no check that factual answers carry a citation. | Browser sends the whole history, including Trinity's replies, so a visitor can fake earlier turns. Low impact, easy fix. |
| L6 Cost | Prompt cached, $50/month per-org budget, 60 questions/hour/user. Missing: growing conversation inside the look-up loop is not cached. | Prompt cached, 1,500/day site-wide cap. |
| L7 Tracing | Partly. Model, prompt version, look-ups, sources, tokens, cost, thumbs up/down stored. Missing: time per answer; no quality view. | Admin can read chats; no quality view. |
| L7 Evals | **None for chat.** Only classification has an eval (`tests/ai-eval/classification.eval.ts`). Model can be swapped with an env var. | None. |

## Parts of the PDF to skip for Trinity
- **Semantic cache:** no. Each user sees different data (RLS) and the TMF changes all day; a stale answer is a GxP risk.
- **Model routing to a cheap model:** not now. Accuracy matters more than cost; bill is capped. Revisit with eval data.
- **Input injection classifier:** not needed. The dangerous leg (sending data out) is already removed.
- **MCP servers and write tools:** not now. "Trinity only advises, never files" is deliberate.

## Is the PDF useful?
Yes as a checklist, not as a plan. It found the real gaps (no chat evals, homepage history, no citation check, vault
text not readable). It is written for a high-volume company HR chatbot where cost is the main worry; about half of it
does not fit a low-volume regulated system, and it says nothing about AI provenance, audit trails, validation or
"AI advises, people decide". Our own rules (Part 11, GxP rules, due-diligence answers) are the better guide.
