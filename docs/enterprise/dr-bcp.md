# Disaster recovery and business continuity plan (DRAFT)

Status: **draft** for system owner review. Becomes effective after the first restore drill
(`docs/validation/restore-drill-runbook.md`) confirms the targets, and after approval by the independent QA
reviewer. The operating procedure is SOP-006 (`docs/quality/SOP-006-backup-restore-continuity.md`); this plan sets the
targets, scenarios and gaps. Related: SOP-005 incident management, SLA, security architecture, vendor risk assessment.

## 1. Targets

| Target | Value | Confirmed by |
|---|---|---|
| Recovery time objective (RTO): service usable again | ≤ 4 hours | Restore drill (pending) |
| Recovery point objective (RPO): most data that may be lost | ≤ 24 hours (daily backups); less if point-in-time recovery is enabled | Restore drill (pending) |
| Audit trail | Must come back complete and verifiable (hash chain 0 broken links) | `scripts/restore-verify.sql` |
| Document files | Every restored record's file must match its stored SHA-256 | `scripts/restore-verify-files.mjs` |

## 2. What can fail, and the response

| Scenario | Likely impact | Response | Recovery source |
|---|---|---|---|
| Application deploy breaks a function | Function down, data intact | Roll back to the previous deployment in Vercel (minutes); fix under change control | Vercel deployment history |
| Hosting provider outage (Vercel) | Service down, data intact | Status page notice; wait or redeploy to another Vercel region | Git repository + environment record |
| Database provider outage (Supabase) | Service down | Status page notice; provider recovery; if prolonged, restore the latest backup into a new project in another region | Supabase backups |
| Data corruption or wrong data change | Records wrong | Do not delete anything. Identify from the audit trail; correct through the normal workflows with a reason; if needed restore to a temporary project and compare | Audit trail, backups |
| Loss of the file bucket | Records intact, **files lost** | **Gap G1**: today there is no independent copy of document files | (none yet) |
| Leaked key or credential | Possible exposure | Incident procedure: rotate the key (Supabase service key, API keys, Resend, Anthropic), revoke sessions, review audit and access logs | Provider dashboards |
| Founder unavailable | No one to operate or fix | Named backup engineer with access instructions held in escrow; escrow release triggers | Escrow deposit (gap G4) |
| Company ceases trading | Clients lose the service | Escrow release; clients receive full transfer packages; 90-day read-only period in the contract | Escrow, exports |

## 3. Known gaps (must close before claiming the plan works)

| # | Gap | Action | Owner |
|---|---|---|---|
| G1 | Document files are not covered by database backups; the weekly storage copy in SOP-006 §4.2 is not running yet | Nightly copy of the `Documents`, `exports` and `isf-documents` buckets to an independent store in another region, with its own retention; included in the restore drill | Owner decides the store; Claude builds the copy job |
| G2 | No restore drill yet | Run the runbook; file the record | Owner + Claude |
| G3 | Point-in-time recovery not confirmed | Check the plan; enable if available | Owner |
| G4 | Key-person dependency | Backup engineer named; escrow agreement with operating instructions | Owner |
| G5 | Secrets inventory | Offline, access-controlled list of every environment variable (name, purpose, where to obtain), reviewed quarterly | Owner |
| G6 | Package size limit (Fix 11) | Multi-part ZIP/archive/transfer packages built (Fix 11), so a full study can always be exported. Left: raise the storage upload limit for single-file EMS packages | Owner |

## 4. Communication during an incident

- Clients: as in the incident response procedure (Critical within 4 hours of detection), and on the status page.
- Updates every 4 hours for Critical incidents until resolved; a written report afterwards.

## 5. Testing and review

- Restore drill before the first client go-live, then yearly and after a hosting or backup change.
- Tabletop exercise of one scenario from section 2 yearly, recorded.
- This plan is reviewed yearly and after every Critical incident.

## Approval

| Role | Name | Signature | Date |
|---|---|---|---|
| System owner | | | |
| Independent QA | | | |
