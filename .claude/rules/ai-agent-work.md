---
paths:
  - "lib/api/trinity*.ts"
  - "lib/api/ai.ts"
  - "lib/siteAssistant*.ts"
  - "app/trinity/**"
  - "app/api/site-assistant/**"
  - "app/api/v1/studies/*/trinity/**"
  - "app/api/v1/trinity/**"
  - "tests/ai-eval/**"
  - "tests/**/trinity*"
  - "docs/part63-plan.md"
  - "docs/trinity-ai/**"
---

# AI and Trinity work: use the installed skill, repos and tools (owner rule, 2026-12-03)

Before planning or writing any AI, Trinity, agent or eval code, use what is installed. Don't wait to be asked.

DO
- Load the **`claude-api` skill** first (tool use, tool loop, streaming, caching, model ids). Never answer Anthropic API
  questions from memory.
- Read the matching pattern in the reference clones at `C:\Users\rohit\Desktop\agent-references\` (README there):
  - `claude-cookbooks/patterns/agents`, `tool_use`, `tool_evaluation`, `evals`: agent loops, tools, evals.
  - `12-factor-agents/content`: factor 6 (pause/resume) and factor 7 (contact humans with tools) for the confirm step.
  - `camel-prompt-injection`: code picks targets, the model only chooses (Part 63 rule 4).
  Copy patterns, not code (cookbooks are Python). Read only: never run their code or notebooks.
- Build evals and red-team tests with **promptfoo** (devDependency, pinned): DEV data only, always
  `PROMPTFOO_DISABLE_TELEMETRY=1`, local mode, never its cloud or sharing features with study data.
- Follow `docs/part63-plan.md` design rules and `docs/trinity-ai/03-gap-list.md`; tick items in work_state
  `trinity-ai-governance`.
- Say in the plan or reply which skill, repo file or tool was used, so the owner can see it.

DO NOT
- Install other agent frameworks or skills (LangChain, LangGraph, Vercel AI SDK, Claude Agent SDK, small third-party
  skills) or langfuse without the owner's OK.
- Replace Trinity's own loop in `lib/api/trinity.ts` with the SDK tool runner (our loop carries budget, look-up cap,
  sources and usage records).
- Upgrade promptfoo or the Anthropic SDK to a release less than two weeks old.
