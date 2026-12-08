# SOP-005 Incident management and customer notification

| | |
|---|---|
| Version | 0.1 draft, 2026-10-14 |
| Owner | System Owner (incident lead) |
| Approver | QA reviewer |
| Builds on | `docs/enterprise/incident-response.md` (working checklist and contact list) |

## 1. Purpose
Detects, contains and resolves security incidents, personal-data breaches and service outages, and tells customers
within the times their contracts and the law require.

## 2. Scope
TMF360 production and the services it depends on: Vercel, Supabase, Resend, Anthropic and GitHub.

## 3. Severity

| Level | Examples | Customer notice |
|---|---|---|
| Critical | Service down; data exposed to the wrong organisation; audit chain broken; credentials or keys leaked | Affected customers within **4 hours** of detection |
| Major | A GxP function broken with a workaround; suspected but unconfirmed exposure | Within 1 working day |
| Minor | Degraded performance; cosmetic faults | In the next release notes |

A **personal-data breach** is notified to the affected customers (Trial360 acts as processor) without undue delay,
and no later than **72 hours** after Trial360 becomes aware of it. Each customer can then meet its own GDPR, HIPAA
and contractual duties. If a DPA or BAA sets a shorter time, that time applies.

## 4. Detection
- External uptime monitoring of the sign-in page and `GET /api/status` (database check), every minute, with alerts
  to the incident lead.
- Account lockout alerts to customer administrators (Part 32e). Repeated lockouts across organisations are
  investigated as a possible attack.
- The IQ check, including audit hash-chain verification, after every release and at every periodic review.
- Reports from customers, through the support address in the contract.
- Provider security notices.

## 5. Procedure

### 5.1 Respond
1. **Record.** Open an incident record with:
   - the UTC time of detection
   - the reporter
   - the symptoms
   - the first severity

   Keep a timeline from this point.
2. **Assess** within 30 minutes:
   - the severity
   - whether personal data is involved
   - which organisations and studies are affected
3. **Contain.** Examples:
   - revoke sessions or API keys
   - rotate secrets in Vercel and Supabase
   - switch off the affected feature or AI capability
   - block the route
   - pause cron jobs

   Preserve evidence: logs, audit-trail extracts, deployment IDs. Never delete data or audit records.
4. **Notify** affected customers within the times in §3, using the contacts in each contract. Say:
   - what happened
   - what data and studies are affected (as far as known)
   - what has been done
   - what the customer should do
   - when the next update will come

   Updates follow at least daily until resolved.
5. **Fix and verify.** Fix under SOP-003 (the emergency route if needed). Then:
   - re-run the IQ check, including `verify_audit_chain`
   - re-run the affected OQ tests

### 5.2 Close
6. **Close.** Record:
   - the root cause
   - the impact: organisations, records, time window
   - the actions taken

   Raise CAPA under SOP-004. For Critical and Major incidents, send affected customers a written report within
   10 working days.

## 6. Exercises
Run a tabletop exercise once a year, for example a leaked API key or a cross-organisation exposure. Record it, and
update this SOP and the contact list.

## 7. Records produced
Incident records with timeline, notifications sent, evidence, fix commits, test results and the customer report;
exercise records.

## 8. References
21 CFR 11.10(e); EU GMP Annex 11 §13; GDPR Art. 33 and 28(3)(f); HIPAA 45 CFR 164.410.
