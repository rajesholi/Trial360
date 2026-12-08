# First client onboarding plan (readiness checklist item 16)

How a new sponsor goes from signed pilot to a live, validated study in **8 weeks**, followed by live use and a mock
inspection to day 90. Client-neutral: the client-specific offer lives in `clients/<client>/` (git-ignored).
Steps name the screens and functions that exist today; nothing here needs new code.

## Roles

| Role | Who | Does |
|---|---|---|
| Implementation lead | Trial360 | Runs this plan, sets up the organisation, runs migration batches with the client, weekly status |
| Validation lead | Trial360 | Executes IQ/OQ on the pilot release, prepares PQ scripts, writes the validation summary |
| Client TMF lead | Client | Owns the file plan, mapping decisions, user list, acceptance of each migration batch (signed) |
| Client QA | Client | Approves the validation plan, witnesses PQ/UAT, signs the validation summary |
| Client CRO contact | CRO (if any) | Supplies the legacy TMF export (EMS or files + index), joins CRO training |
| Mock inspector | Client QA or third party | Runs the week-11 mock inspection |

## Before week 1 (contract and access)

- Pilot agreement, Quality Agreement (with `docs/trust/validation-responsibility-matrix.md`), DPA signed.
- Client sends: user list with roles, study list (CSV), country and site list (CSV), legacy TMF index, SOP names
  that the TMF plan must follow.
- Decide together and record: AI switches (classification and OCR for scans are **on** by default; metadata
  extraction, pre-QC checks and summaries are off), two-factor sign-in required (recommended yes), SSO e-mail domain, idle
  sign-out minutes, retention period per study.

## Weeks 1–2: set-up

| # | Step | Where in TMF360 | Done when |
|---|---|---|---|
| 1 | Create the client organisation and its first System Administrator | Trial360 admin (`/admin`) | Admin signs in, accepts the e-signature statement |
| 2 | Security settings: require two-factor, SSO domain, idle timeout, lockout | My profile → organisation sign-in settings (administrators) | Settings saved with reason (audited) |
| 3 | Invite leadership users (TMF Lead, QA, Super User) at platform level | User management (platform level) | All accepted; two-factor set up |
| 4 | Create studies and sites in bulk | Bulk import (studies CSV, then sites CSV) | Studies, countries, sites and enrolment targets match the client's list |
| 5 | Study set-up: product type (device studies switch on device artifacts; install the device pack if needed), lifecycle status, milestones | Study → Lifecycle, Countries & sites, TMF configuration | Study Story shows the expected dates |
| 6 | eTMF plan: apply the plan template, adjust applicability per artifact with rationale | Configuration → eTMF plan, then Navigator → Apply eTMF plan | Expected documents generated; completeness shows 0 % Final |
| 7 | QC workflow and file plan steps per artifact type; signature matrix review | Configuration → QC settings and file plan steps | Client TMF lead approves the configuration (screenshot + export kept) |
| 8 | Study users and CRO access (CRO members with expiry date; site restriction where needed) | Study → Study members, CRO & site access | Each user sees only their studies/sites (checked by the client) |
| 9 | Intake e-mail: study alias and sender allow-list | Document Intake → intake e-mail box | A test e-mail from an allowed sender lands in Intake; a refused sender gets the reply |
| 10 | Retention policy per study | Archive & retention | Policy recorded |
| 11 | Training study for practice (`is_training`), training-only accounts for new users | Study → Lifecycle → Make training; User management → Environment: Training only | Users practise without touching the real study |

## Weeks 3–5: migration

1. Build the mapping table with the client TMF lead: legacy type → Reference Model artifact, statuses, dates,
   sites, countries. Keep it as a signed attachment to the migration record.
2. Receive the legacy content: an **EMS package** (preferred, metadata travels with each file) or files plus a CSV
   index.
3. Load in batches, for example by zone. Files with a CSV index have no batch size limit beyond the 300-second steps
   (measured in `docs/trust/evidence/demo-evidence.md`). **An EMS package must fit the storage upload limit (about
   50 MB today, Fix 11)**, so a large EMS handover is sent as several packages.
4. For each batch: server verification (re-hash of every file), dry run, resolve or exclude every exception with a
   reason, reconcile counts and hashes, **signed acceptance by the client TMF lead**.
5. After the last batch: completeness and health figures are compared with the client's manual counts; any
   difference is explained in the migration report. Download the batch audit reports.

## Weeks 5–7: validation (pilot release)

- IQ on production for the pilot release (`scripts/iq-check.sql`), recorded under Releases & validation.
- OQ report for the release (`scripts/oq-run.mjs`), with any deviation recorded and closed.
- PQ / UAT with the client's users on their real study, using the scenarios in
  `docs/validation/iq-oq-pq-protocol.md` and the end-to-end scripts as a starting point: filing through Intake,
  QC accept and reject, e-signature, expected documents and completeness, search, reports, export.
- Timed full export and EMS round trip on the client's study (KO-4 / KO-6), kept as evidence.

## Week 8: go-live

- Client QA signs the validation summary (interim, pilot scope).
- Users trained (below) and their training records filed.
- From go-live the client files new documents in TMF360. During the pilot the client's existing system stays the
  official record unless the client decides otherwise in writing (parallel run).

## Weeks 9–13: live use and mock inspection

- Weekly: TMF Health review, overdue tasks, open QC queries (30-minute call).
- Monthly: standard reports exported to the client.
- Week 11: **mock inspection**. Inspection session with agreed scope, inspector link and access code, document
  request queue, activity log exported afterwards.
- Week 12: archive package rehearsal on a copy study; restore drill evidence shared.
- Week 13: pilot review against the success measures; go / no-go for the full contract.

## Training (included)

| Session | Audience | Length | Content |
|---|---|---|---|
| Administrator | System Administrator, TMF Lead | 2 h | Users and roles, security settings, study set-up, CRO access, releases |
| TMF team | TMF Lead, CTAs, CRAs | 2 h | Intake, indexing, QC, expected documents, search, reports |
| QA and inspection | QA, Super User | 1.5 h | Audit trail, signatures, oversight activities, Inspection Mode, exports |
| CRO / site | CRO and site users | 1 h | Their studies only, sending documents, answering QC queries |

Each user practises in the training study first. Attendance and a short quiz are recorded as training records.

## Weekly status report (to the client)

Plan versus actual by step, migration batches (loaded, accepted, exceptions open), validation status, open risks
and decisions needed, next week's steps.

## Known limits to agree before start

- EMS packages of about 50 MB each until the storage limit is raised (above).
- One export package: up to 2,000 documents; a large study arrives automatically as several ZIP parts (Fix 11).
- PDF/A renditions need the converter to be switched on in production; until then exports carry original files.
- Measured times are from the test environment; re-measure on the pilot before putting times in a contract.
