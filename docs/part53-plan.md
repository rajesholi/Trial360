# Part 53: Participant360 data out and KPIs

Phase 8 of `docs/participant360/plan.md` (D18, D24, D25). Status: **built on DEV 2026-11-26** (integration 10/10, e2e p360-reports 20/20).
Sources: EMA 2023 computerised systems guideline, Annex 5 (R01: the investigator must have continuous access to, and
a copy of, the data, not under the sponsor's exclusive control); FDA guidance on electronic source data (certified
copies: a copy verified to have the same content and meaning as the original, with its audit trail).

## In plain English

Three things:

1. **Investigator copy (certified copy).** For any participant, site staff download one ZIP file with everything
   Participant360 holds about that participant's entries: every answer as first sent, every approved correction next
   to it, site entries, follow-ups, alerts, reminders sent, and the participant's full audit trail (with the hash chain
   values, so anyone can check nothing was altered). A manifest lists each file with its SHA-256 checksum, who made the
   copy and when (server time). The ZIP's own checksum is shown on screen and written to the audit trail, so the copy
   can be proven identical later. No sponsor involvement.

2. **Study export (CSV, codes only).** One row per answer for the whole study: participant code, questionnaire and
   version, window, status, when it was received, how it was entered, the question, the answer in force, and the
   original answer if it was corrected. No names, emails or phone numbers, so it can go to a sponsor or data manager.
   Every export is audited (who, when, row count, checksum).

3. **KPI panel** on a new **Reports** tab: completion within window by week (last 8 weeks), missed entries followed up
   within 2 business days, median time from safety alert to acknowledgement, participants with no sync in 8 days,
   median correction turnaround, reminder delivery rate. Each figure says how it is counted.

**My recommendation:** approve as written. Two choices I made:
1. **ZIP with CSV and JSON, not PDF.** A certified copy must keep content *and meaning*; CSV and JSON keep every value
   and timestamp exactly and can be re-checked by machine. A readable summary (README) is inside. A PDF view can come
   later if an inspector asks for one.
2. **"File into the ISF" is a separate small part (53b).** Filing needs the person to choose the ISF Index placeholder
   (CDISC ISF artifact) and goes through the ISF's own upload and filing functions (D31: the receiving module owns the
   link). Building it with the copy would mix two modules' rules in one step.

## Decisions

| # | Decision | Why |
|---|---|---|
| P53-1 | **Who:** Site Coordinators and Investigators with study access (Site360 has no Data Manager role). Participants can't export. | D20. |
| P53-2 | **Certified copy** `GET /api/v1/p360/exports/participant/:id`: ZIP with `README.txt`, `windows.csv` (every diary window and its status), `entries.csv` (one row per answer: original, in force, corrected flag), `corrections.csv`, `followups.csv`, `alerts.csv`, `reminders.csv`, `audit_trail.csv` (sequence, action, actor, time, detail, prev hash, record hash), `manifest.json` (participant code, study, generated at and by, each file's SHA-256 and row count, chain check result). Built from one database read as the user (RLS applies). Audit entry "Certified copy generated" with the ZIP's SHA-256. | R01; FDA eSource (certified copy). |
| P53-3 | **Study export** `GET /api/v1/p360/exports/study/:id`: one CSV, codes only (no full name, email, phone, free-text notes from site entry or follow-up, which can hold names). Audit entry "Study data exported" with rows and SHA-256. | D25; privacy. |
| P53-4 | **KPIs** from one database function per study, counted on the server; each with its definition shown under it. Weeks are Monday-based in UTC. | D24. |
| P53-5 | **Reports tab** `/site360/participant360/reports`: KPI cards, study export button, participant list with "Download certified copy", and the last 20 exports (who, when, what, checksum). | O2. |
| P53-6 | **CSV safety:** values starting with `=`, `+`, `-` or `@` are prefixed with `'` so spreadsheets don't run them as formulas; UTF-8 with BOM for Excel. | Standard CSV-injection guard. |

## Not in this part
- Filing the certified copy into the ISF (Part 53b). CDISC SDTM QS export (later, D25). PDF rendering of the copy.
- Sponsor user accounts in Participant360 (sponsors get the CSV from the site).

## Steps
1. **SQL** `supabase/migrations/20261230000001_part53_p360_exports.sql` (DEV first, then PROD): `p360_participant_copy(participant)`
   (jsonb with all sections, staff access check), `p360_study_export(study)` (rows, codes only), `p360_kpis(study)`,
   `p360_log_export(...)` (audit), `p360_export_list(study)`.
2. **Server:** `lib/p360/exports.ts` (CSV writer with the injection guard, ZIP via JSZip, SHA-256), the two export routes,
   `GET /api/v1/p360/reports?study=` (KPIs + export list).
3. **Screens:** Reports tab and page.
4. **Tests:** integration (copy has every section and matches the database; corrected answers show both values;
   manifest checksums match the files; audit chain result included; study export has no names, emails or notes;
   formula guard; Coordinator and Investigator can, participant and other organisation can't; exports audited; KPI
   figures on a known fixture) and e2e (Reports tab shows KPIs, study export downloads, certified copy downloads and
   the checksum on screen matches the file).

## What changes and impact
- **Database:** read functions and audit entries only. No new tables, no change to stored data.
- **Site360:** a Reports tab under Participant360.
- **Participants:** nothing visible.
