# Part 53b: File a Participant360 certified copy into the ISF

Phase 8 of `docs/participant360/plan.md` (D18, D31). Follows Part 53. Status: **built 2026-11-26** (integration 9/9, e2e p360-reports 28/28; ISF records, AI and controls suites rerun after the receipt helper move: 42/42).

## What it does

On the Reports tab, each participant row gets **File into ISF** next to "Download certified copy". The person chooses
the ISF Index placeholder, gives the record a title, and the same certified copy ZIP (Part 53) is filed into that
study's ISF at the participant's site as a new **Draft v1** record. From there the ISF's own review and approval
rules apply.

## Decisions

| # | Decision | Why |
|---|---|---|
| P53b-1 | **The ISF owns the filing.** The Participant360 route builds the ZIP, then hands the bytes to an ISF helper (`isfStoreReceipt` in `app/api/v1/isf/_lib/isf.ts`, the same code the ISF upload route uses) and files with the ISF's `isf_add_record` as the user. No Participant360 code writes `isf_*` tables. | D31; agent isolation. |
| P53b-2 | **Placeholders offered:** the Applicable or Provided-by-Sponsor items of `ISF_13.03.03 Final Participant Data` (default: `-01 Data Extract`) and `ISF_03.03.02 Participant Reported Outcome Data`, from the CDISC ISF RM v1.0. The person picks one; nothing is filed automatically. | ISF RM Tab 3; the site decides where a record goes. |
| P53b-3 | **No ISF yet / no site on the participant:** the button explains why it can't file ("Start this study's ISF first" or "This participant has no site"). | No dead ends. |
| P53b-4 | **Audit on both sides.** The ISF audit trail records the filing (existing). The Participant360 audit trail gets "Certified copy filed to ISF" with the SHA-256, rows, ISF record id and placeholder code. The ISF version's file hash equals that SHA-256, so the two trails link. | Part 11 traceability. |
| P53b-5 | **Duplicates allowed but shown.** If the same bytes are already filed in this ISF, the result says so. A new copy made later has new bytes (new audit entries), so it files as a new record. | Same rule as an ISF upload. |

## Changes

1. SQL `20261231000001_part53b_p360_isf_filing.sql`: `p360_log_isf_filing(participant, sha256, rows, record, placeholder)`;
   `p360_export_list` also lists "Certified copy filed to ISF".
2. `app/api/v1/isf/_lib/isf.ts`: `isfStoreReceipt()` (moved from the uploads route; the route calls it).
3. `app/api/v1/p360/exports/participant/[id]/isf/route.ts`: GET placeholders; POST file.
4. Reports page: **File into ISF** button and modal (placeholder select, title, "What happens next").
5. Tests: integration (files a Draft record, hash matches, audit on both sides, Not Applicable refused, outsider refused,
   no ISF explained); e2e step in `p360-reports.mjs`.

## Not in this part

Filing the study CSV (it goes to the sponsor, not the ISF). Automatic filing on a schedule.
