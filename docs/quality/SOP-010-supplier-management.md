# SOP-010 Supplier (subprocessor) management

| | |
|---|---|
| Version | 0.1 draft, 2026-10-14 |
| Owner | System Owner |
| Approver | QA reviewer |
| Builds on | `docs/enterprise/vendor-risk-assessment.md` |

## 1. Purpose
Makes sure the services TMF360 relies on are assessed before use, are bound by suitable agreements, and are kept
under review. Customers are told about changes to subprocessors.

## 2. Scope
Every supplier that hosts, processes or can access customer data, or whose failure would stop the service. Today
these are:
- Vercel (application hosting)
- Supabase (database, authentication, file storage)
- Resend (e-mail)
- Anthropic (AI, only when switched on)
- GitHub (source code; no customer data)

## 3. Procedure

### 3.1 Assess and contract
1. **Assess before use.** Record in `docs/enterprise/vendor-risk-assessment.md`:
   - the service and the data it handles
   - the hosting region
   - security certifications (for example the SOC 2 Type II report, read and dated)
   - the provider's SLA, backup and incident terms
   - the risk rating and mitigations

   A new supplier that will handle customer data needs the QA reviewer's approval.
2. **Agreements.** Before any customer data is processed, a data processing agreement is in place. A BAA is in
   place before any US protected health information is processed.

### 3.2 Changes and review
3. **Subprocessor list and change notice.** Trial360 keeps the subprocessor list in the DPA and on the trust page.
   Customers get at least **30 days' notice** before a new subprocessor handles their data, or as their DPA
   requires.
4. **Annual review.** For each supplier:
   - obtain its current SOC 2 report or equivalent, and note any exceptions in it
   - check its SLA performance and incidents
   - check any change in region or terms

   Update the assessment and record the review.
5. **Supplier incidents.** A supplier's security notice that affects TMF360 is handled under SOP-005.

## 4. Records produced
Supplier assessments; agreements (DPA, BAA); annual reviews; subprocessor change notices.

## 5. References
EU GMP Annex 11 §3; GDPR Art. 28; 21 CFR 11.30 (open systems).
