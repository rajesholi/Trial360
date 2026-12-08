# Use the installed skills, agents, tools and repos on every task (owner rule, 2026-12-03)

On every task while building Trial360 OS, check this map first and use what fits, without being asked. Say in the
plan or reply which skill, agent, tool or repo was used. If nothing fits, say so and carry on; if a gap keeps coming
up, suggest one (find-skills) but install nothing without the owner's OK.

**Match the tool to the size of the task.** A small fix or a question needs no extra skills or agents; load what the
task actually needs. **Suggest, don't run on your own:** `claude-security` scans and `code-review` above medium
level (they are slow and costly); ask the owner first.

## Order of authority (when two disagree)
1. CLAUDE.md "10 Rules", `.claude/rules/*`, owner memory (e.g. house design, no em dashes, orb frozen).
2. Project skills `trial360-*` (they encode those rules).
3. Outside skills and repos (general advice; adapt to 1 and 2, never the other way round).

## Task → what to use
| Task | Use |
|---|---|
| Session start, "what exists", roadmap | `trial360-context`; claude-mem `work_state_read`; `scripts/prod-inventory.sql` (PROD facts only from a query) |
| Planning a part | claude-mem `make-plan` / `mem-search` for past decisions; Plan agent for large designs; `docs/partN-plan.md` |
| Any plan, doc, report or deck that describes current code; any "done", "passing", "exists" claim | `verification-before-completion`. Owner rule 2026-12-06 (after the Trinity plan v0.1 listed things as existing that were not): grep/read the repo for every claim about current code BEFORE writing it, and cite file:line; mark anything unchecked as "not verified". PROD facts only from a query. |
| Any SQL or schema | `trial360-database` + `supabase-postgres-best-practices`; `database-agent`; DEV first |
| TMF / ISF domain | `trial360-etmf-domain`; ISF: `docs/isf/CLAUDE.md` + `docs/isf/plan.md` |
| Site360 Site Coordinator Agent | `trial360-site-agent` |
| Any UI page, panel, email, export | `trial360-page-builder` (house design wins); `accessibility` for WCAG checks; `dataviz` for charts and KPI tiles |
| Public pages / homepage | `.claude/rules/public-pages.md` first; `design-taste-frontend` and `hallmark` (this PC only, not committed) only when the owner names them |
| Mockup or screenshot to code | `screenshot-to-code` for layout only, then convert to inline styles (Rule 1: no Tailwind) and house tokens; Figma MCP + `figma:figma-design-to-code` for Figma links |
| AI, Trinity, agents, evals | `claude-api` skill + `.claude/rules/ai-agent-work.md` (agent-references clones, promptfoo) |
| Health data exchange (EHR, FHIR, Connect360) | `fhir-developer-skill` |
| Code changes + deploy cycle | `build-agent` |
| Before every commit | `trial360-compliance` + `compliance-agent`; `scripts/pre-commit-check.sh` |
| Bug hunt / review of a diff | `code-review`; `simplify` for cleanups |
| Security review | `claude-security` skill (scan changes or a part); `docs/trust/owasp-self-assessment.md` |
| Verify a page works | `test-agent`; Playwright MCP / `tests/e2e/*.mjs`; `run` skill to launch the app |
| Unit / integration tests | vitest (`npm test`, `npm run test:integration` on DEV only) |
| Validation, SOPs, trust answers | `docs/validation/*`, `docs/quality/SOP-*`, `docs/trust/question-bank.csv` + `scripts/trust-check.mjs` |
| Documents for people (reports, decks, sheets) | Artifact quickstart / `docs` skill; `pptx`, `docx`, `xlsx`, `pdf` only when that file type is asked for |
| Business questions (pricing, competitors, plan) | `founder-skill:*` (outputs in Desktop/trial360-business) |
| Looking for a missing capability | `find-skills` (check installs, source, stars; ask before installing) |

## Never
- Let an outside skill override a project rule (Tailwind, a new palette or font, a hero change, em dashes in UI).
- Run code from reference clones or untrusted downloads; read them only.
- Install, upgrade or remove skills, packages or repos without the owner's OK (pin versions at least two weeks old).

## Keep this map current
When a skill, agent, tool or repo is added or removed, update the table above in the same change.
Outside skills reviewed by the owner 2026-12-03:
- Committed (in `.claude/skills/`, listed in `skills-lock.json`): supabase-postgres-best-practices, accessibility,
  fhir-developer-skill, find-skills, screenshot-to-code, verification-before-completion (obra/superpowers, MIT,
  one SKILL.md, added 2026-12-06 at the owner's request). Never run their bundled scripts.
- This PC only, git-ignored, to be removed when the homepage design work ends: design-taste-frontend, hallmark
  (and their working folders `.taste-skill/`, `.hallmark/`, `public/.hallmark/`).
- Removed: frontend-design (overlaps the house design), wave-shader (unused; photo hero, orb frozen).
`npx skills` keeps its store in `.agents/` (git-ignored); on this PC `.claude/skills/<name>` are junctions to it.
