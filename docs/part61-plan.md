# Part 61: Site360 study-first navigation

Why: Site360 (`/site360`) has 20 links in one sidebar and the current study is a small dropdown in the header. A site
runs several studies, and each study has its own participants, ISF, supplies, safety reports and visits. The ISF and
the four Participant360 staff pages each keep their own study dropdown, so a user can switch study on one page and
still see the old study on another. TMF360 solved the same problem in Part 34. Owner request 2026-11-27: make Site360
work the same way (Login, Studies, choose a study, work inside it) and create studies only from the Studies page.

Scope: Site360 only. **No new features and no database changes.** Every panel already exists and every Site360 table
is already filtered by `study_id` (checked 2026-11-27). Panels keep their current look; the new shell and Studies page
use the TMF360 look (Part 34 screenshot). Panel restyle is a later part.

## The flow (copies D153 to D156)

```
Login -> Studies (site level) -> choose a study -> Study Dashboard (study level) -> work
```

- **D201 Study in the URL.** The study workspace is `/site360/studies/<study uuid>/<panel>`. Site-level pages are
  `/site360?view=<panel>`. `localStorage` keeps only "last study opened" (for "Continue <code>"); it is never the
  source of truth.
- **D202 One-study users skip Studies** and land on that study's Dashboard.
- **D203 No access, no workspace.** A study URL that is not one of this site's studies returns to Studies with
  "That study does not exist or you do not have access to it." RLS already blocks the data.
- **D204 Studies are created only on the Studies page**, by Site Coordinators and System Administrators
  (`SITE_MANAGER_ROLES`), through a new server route. The workspace has no New study button.

## The layout (D205)

| SITE LEVEL (`/site360`) | STUDY LEVEL (`/site360/studies/<id>/...`) |
|---|---|
| **STUDIES**: Studies (landing: study cards, Continue, New study) | **OVERVIEW**: Dashboard, Site Activation |
| **ADMINISTRATION**: User management (site staff accounts) | **STUDY**: ISF, Participants, Diary follow-up, Safety alerts, Questionnaires, IP & Supplies, Safety Reporting, Monitoring Visits, Payments |
| | **OVERSIGHT**: Inspection Readiness, Report, Audit Trail, Archived |
| | **TEAM**: Tasks, Messages, Queries |

Header, both levels: logo mark, "Site360 · Site Operations Platform", Help (Ticket), user email, Sign out.
Inside a study the header also shows "All studies", the study code, phase and status. As in TMF360, another study is
chosen on the Studies page, not from the header (no header switcher).

## What the code check found (2026-11-27)

1. **All data is already per study.** Every query in `app/site360/page.tsx` filters by `site_id` and `study_id`.
2. **Duplicate study codes** are already blocked by the unique index `studies_org_code (org_id, study_id)`. The new
   route turns that error into a plain message.
3. **New study writes from the browser** (`studies` then `site_studies`) with a client date for `activation_date`.
   It moves to `POST /api/v1/site360/studies`: role check on the server, server date, creator recorded
   (`studies.user_id`, `site_studies.created_by`; `created_at` is the database clock).
4. **Site Activation hard delete** (`site_activation_items .delete()`, breaks rule 9). The table has no `deleted_at`.
   Without a database change: the Delete button is replaced by "Not applicable" (status `N/A`, row kept, can be
   restored); N/A items are left out of the readiness percentage.
5. **Study Members section does not work** (logged as a numbered fix). It writes columns `study_members` does not have
   (`name`, `status`, `created_at`; the table has `full_name`, `is_active`, `added_at`), never sets `user_id` (which
   `site360_can_access_study` needs to grant access), and hard deletes. It sits inside User management, which becomes a
   site-level page with no study, so the section is removed in this part. A working "Study team" page (choose existing
   site users, revoke instead of delete) is its own small part.
6. **ISF and Participant360 staff pages** (`/site360/isf`, `/site360/participant360/{follow-up,alerts,questionnaires,
   reports,schedules}`) keep their addresses (rule 4). They read the study from `?study=<uuid>` (falling back to the last
   study opened, so old links still work), lose their study dropdowns, and get a "Back to <code>" link to the study
   workspace.

## Build steps

### 61a: Routes, shell and Studies page
- `app/site360/studies/[studyId]/[[...panel]]/page.tsx` renders the Site360 shell (same pattern as TMF360).
- `app/site360/page.tsx`: read study and panel from the URL; site level vs study level; sidebar split as D205;
  header in the TMF360 look; Studies landing (cards, Continue, New study for managers); D202, D203.
- `POST /api/v1/site360/studies` (zod body, `requireUser`, role and Site-organisation check, insert study + link to
  the site, 409 on a duplicate code).
- Remove the Study Members section from User management.

### 61b: ISF and Participant360 pages follow the URL
- Shared helper `lib/site360Study.ts`: pick the study from `?study=`, else the last opened, and the workspace link.
- ISF page and the five Participant360 staff pages use it; dropdowns removed; "Back to <code>" link.
- Workspace sidebar links pass `?study=<uuid>`.

### 61c: Activation "Not applicable", tests, release
- Replace Delete with Not applicable / Restore; readiness excludes N/A.
- E2E `tests/e2e/site360-workspace.mjs`: Studies page, New study (manager only), duplicate code message, open a
  study, URL keeps place on refresh, unknown study id returns to Studies, ISF link carries the study, one-study user
  skips Studies. Update existing Site360 / ISF / P360 e2e suites that open `/site360` or the pages' study dropdowns.

## Checks before release
- `npm run build` clean; unit tests; `site360-workspace`, `site360-participant-status`, `isf-index`, `isf-controls`,
  `p360-followup`, `p360-alerts`, `p360-library`, `p360-reports`, `p360-schedules` e2e; integration suite.
- Compliance agent review (new route: server role check, no client timestamps, no hard delete left in Site360 page).
- Every one of the 20 current links is reachable from the new layout (Studies at site level, the rest in a study).

## Noted, not in this part
- Panel restyle to the house design (next Site360 part).
- Working Study team page (see finding 5).
- Organisations with more than one site (Site360 assumes one site per organisation).
- A site-level audit view: Site360 has no site-wide audit table today (`audit_trail` is TMF360's).
