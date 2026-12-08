# SOP-003 Change control and release management

| | |
|---|---|
| Version | 0.1 draft, 2026-10-14 |
| Owner | System Owner |
| Approver | QA reviewer |
| Replaces | `docs/validation/change-control.md` and `docs/trust/release-management.md` become the working detail of this SOP |

## 1. Purpose
Makes sure every change to TMF360 is planned, assessed, tested, approved, released and recorded, and that
customers learn what each release means for their validation.

## 2. Scope
- Application code
- Database migrations
- Hosting configuration and environment variables
- Scheduled jobs
- Validated configuration that Trial360 sets: taxonomy packages, default plans, AI model and prompt versions
- The AI model settings in the hosting environment (`TMF_AI_MODEL`, `TMF_TRINITY_CHAT_MODEL`, `SITE_ASSISTANT_MODEL`):
  setting, changing or removing one is a standard change, released only after the AI evaluation for that capability
  passes on the new model (SOP-009 §4.2). The server logs an active override at start-up; every AI output also stores
  the model that produced it.

Configuration that customers set is controlled by the customer and audited by TMF360 (SOP-003 §5).

## 3. Change classes

| Class | Examples | Path |
|---|---|---|
| Standard | A new part or a feature fix | Full procedure (§4) |
| Emergency | Production impaired, or a security exposure | §6 |
| Documentation only | Wording, plans, evidence documents | Commit with reason; no release testing |

## 4. Procedure (standard change)

### 4.1 Plan and approve the plan
1. **Plan.** Write or update `docs/partN-plan.md`. It lists:
   - what changes and why
   - the requirement IDs affected
   - numbered decisions (D-nn)
   - the database changes
   - the tests to add
   - the validation impact (§4.4)
2. **Approve the plan.** The System Owner approves before code is written. For **Re-test** impact, the QA reviewer
   is informed.

### 4.2 Build and verify
3. **Database first.** Migrations are written and applied to DEV, and verified there, before page code depends on
   them.
4. **Build.** Code changes are made on a local branch. Work-in-progress commits stay local until the part is
   complete.
5. **AI-assisted development.** Code may be drafted with an AI coding assistant. The developer who commits:
   - reads and understands the whole diff
   - runs the gate (step 6)
   - is accountable for the change exactly as if they had written it

   The assistant has no access to production credentials beyond what the developer grants for a command they
   approve. Guard rails in `.claude/settings.json` and `.claude/hooks/pre-tool-check.mjs` block:
   - force pushes and hard resets
   - recursive deletes of source directories
   - database reset and push
   - destructive SQL on PROD
6. **Gate.** All must pass, and a failure blocks the release:
   - `npm run build` with zero type errors
   - `bash scripts/pre-commit-check.sh`, which covers build, module isolation, style rules and the
     due-diligence evidence check
   - the unit suite
   - the full integration suite on DEV
   - the affected end-to-end scripts

   New guards need a mutation check.

### 4.3 Release
7. **Production database.**
   - Dry run inside `begin … rollback` on PROD. It must leave the audit sequence unchanged.
   - Apply.
   - Verify object counts.
8. **Release.** One squashed commit per part on `main`. The commit message lists the requirements, decisions and
   tests. Pushing `main` deploys production (Vercel).
9. **Qualify.**
   - Run IQ on PROD (every row PASS).
   - Probe a new protected route for 401.
   - Run the page health check.
   - Run the OQ if the release has functional change (SOP-002).
10. **Record.**
    - Add a row to the change log in `docs/validation/change-control.md`: date, change, impact.
    - Add a `system_releases` entry with the validation impact. Customer administrators see it in TMF360 and are
      e-mailed for Low and Re-test releases.
11. **Re-test releases.** The QA reviewer reviews the release record within 5 working days. The release note
    lists the affected requirement IDs, so customers can re-run their own scenarios.

### 4.4 Validation impact

| Impact | Meaning | Customer action |
|---|---|---|
| None | No change to validated functions | None |
| Low | New optional function, or a change to a function the customer has not configured | Review; re-test only if adopted |
| Re-test | A change to a validated function or to a control (audit trail, signatures, access, workflow) | Re-run the affected PQ/UAT scenarios |

## 5. Configuration changes inside TMF360
Validated settings require a reason, and the database writes the change to the audit trail. They are:
- taxonomy
- plans
- QC reasons
- health thresholds
- risk weights
- AI switches
- retention
- signature matrix
- product type

Before Trial360 changes a default that alters behaviour (for example the AI model or the default risk weights), it
writes a short impact assessment in the part plan and checks the behaviour afterwards.

## 6. Emergency changes
1. The System Owner may release a fix before plan approval when production is impaired or data is exposed. The gate
   (§4 step 6) still applies, unless running it would prolong a data exposure. In that case the fix is the smallest
   possible change, and the gate runs immediately after.
2. The plan, the change-log row and the QA review follow within 5 working days.
3. An emergency change is always linked to an incident (SOP-005).

## 7. Rollback
A release that fails qualification is rolled back by redeploying the previous production deployment (Vercel).
Database migrations are written to be additive. A failed migration is corrected by a new forward migration, never by
deleting data. A rollback is a deviation (SOP-004).

## 8. Records produced
Part plan; release commit; change-log row; `system_releases` entry; IQ result; OQ report where required; QA review of
Re-test releases.

## 9. References
21 CFR 11.10(k); EU GMP Annex 11 §10; GAMP 5 (2nd ed.) change and configuration management.
