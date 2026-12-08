# Reading list: how to build agentic AI (for Trinity)

If you only read three: #1, #8 (or #9), #10.

## Core "how to build" guides
1. Anthropic, *Building effective agents* (Dec 2024). Workflows vs agents; start simple.
   https://www.anthropic.com/engineering/building-effective-agents
2. Anthropic, *Writing effective tools for agents* (Sep 2025). Narrow, well-named tools with readable errors.
   https://www.anthropic.com/engineering/writing-tools-for-agents
3. Anthropic, *Effective context engineering for AI agents* (Sep 2025). What the agent sees at each step.
   https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
4. Anthropic, *Demystifying evals for AI agents*. Eval harness: run tasks, record steps, grade. Use for item C.
   https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents
5. Anthropic, *Building agents with the Claude Agent SDK*. Gather context, act, verify, repeat.
   https://www.anthropic.com/engineering/building-agents-with-the-claude-agent-sdk
6. OpenAI, *A practical guide to building agents* (Apr 2025, 34 pages). Guardrails and human handoff chapter.
   https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf

## Production principles
7. HumanLayer, *12-Factor Agents*. Factor 7 (contact humans with tool calls) and Factor 6 (pause and resume) = our
   confirm step. https://humanlayer.dev/blog/12-factor-agents (repo: https://github.com/humanlayer/12-factor-agents)

## Security (before any Trinity action)
8. Beurer-Kellner, Tramèr et al., *Design Patterns for Securing LLM Agents against Prompt Injections* (Jun 2025).
   Six patterns that limit an agent after it reads untrusted text. https://arxiv.org/abs/2506.08837
9. Simon Willison's plain-English summary of #8.
   https://simonwillison.net/2025/Jun/13/prompt-injection-design-patterns/

## GxP and clinical trials
10. ISPE iSpeak, *Autonomy without architecture: GxP AI guardrails*. Limited write access by default; human sign-off
    for high-risk actions. (Caution: treats the VALID Act as if it applies; it never became law.)
    https://ispe.org/pharmaceutical-engineering/ispeak/autonomy-without-architecture-gxp-ai-guardrails-competitive
11. ISPE Pharmaceutical Engineering, *The role of humans in the AI age in GxP areas* (Jul/Aug 2026).
    https://ispe.org/pharmaceutical-engineering/july-august-2026/role-humans-ai-age-gxp-areas
12. Clinical Leader, *Human oversight still matters in AI* (Nov 2026). Reports an April 2026 FDA Warning Letter citing
    inappropriate AI use (not verified against the letter itself).
    https://www.clinicalleader.com/doc/human-oversight-still-matters-in-ai-0001
13. Applied Clinical Trials, *A control plane for agentic clinical operations*.
    https://www.appliedclinicaltrialsonline.com/view/control-plane-agentic-clinical-operations-governing-autonomous-digital-actors-regulated-trials
14. pharmaphorum, *Agentic AI and the human element in clinical trials*.
    https://pharmaphorum.com/rd/agentic-ai-and-human-element-building-trustworthy-automation-clinical-trials

## Skills and code repos (checked 2026-12-03)
Installed 2026-12-03: promptfoo 0.126.0 as a pinned devDependency (unit tests + build passed; only production lockfile
change was zod 4.6.6 → 4.6.7; new audit warnings are all inside promptfoo's dev tree). Read-only clones of
claude-cookbooks, 12-factor-agents and camel-prompt-injection in `C:\Users\rohit\Desktop\agent-references\`.

Use:
- **claude-api skill** (official Anthropic, already installed in Claude Code): load before building 63a (tool use,
  tool runner, streaming, caching, model ids).
- **anthropics/claude-cookbooks** (MIT, ~55.6k stars, active): `patterns/agents` (basic workflows,
  orchestrator-workers, evaluator-optimizer), `tool_use`, `tool_evaluation`, `evals`, `observability`. Python notebooks;
  copy the patterns, not the code. https://github.com/anthropics/claude-cookbooks
- **anthropics/anthropic-sdk-typescript** (our SDK, 0.112.x): has a beta tool runner; keep our own loop in
  `lib/api/trinity.ts` because it carries our controls. https://github.com/anthropics/anthropic-sdk-typescript
- **promptfoo/promptfoo** (MIT, ~28k stars, TypeScript, active): evals and red-teaming for agents (prompt injection,
  data exfiltration, excessive agency). Fits the Phase 0 / 63 red-team sets. DEV only, local mode, telemetry off
  (`PROMPTFOO_DISABLE_TELEMETRY=1`), never its cloud with study data. https://github.com/promptfoo/promptfoo
Read only:
- **humanlayer/12-factor-agents** (~27.5k stars): principles. https://github.com/humanlayer/12-factor-agents
- **google-research/camel-prompt-injection** (Apache-2.0): code for "Defeating Prompt Injections by Design" (CaMeL);
  reference for design rule 4 in Part 63. https://github.com/google-research/camel-prompt-injection
Later (monitoring, item D): **langfuse/langfuse** (~38k stars, self-hostable tracing and evals). Not now: adds
infrastructure and traces contain study data; our own tables cover it.
Not a fit: claude-agent-sdk-typescript (for coding/file agents, not a GxP web app); Vercel AI SDK, LangChain/LangGraph
skills (would replace our SDK and loop); mattpocock/evalite (deprecated); small third-party "agent evals" or
"prompt injection" skills (under ~1k installs, unknown authors).

## Background (from memory, links not re-checked)
- Yao et al., *ReAct* (2022): reason, act, observe loop. https://arxiv.org/abs/2210.03629
- Lilian Weng, *LLM Powered Autonomous Agents* (2023). https://lilianweng.github.io/posts/2023-06-23-agent/

No peer-reviewed paper on agentic AI in GxP was found (Dec 2026); clinical material is trade articles and vendor blogs.
