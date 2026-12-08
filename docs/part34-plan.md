# Part 34 — Study-first navigation (TMF360 only)

Why: the TMF360 sidebar has 39 links in one list, several of them look-alikes (Report / Reports & exports; Archived /
Archive & retention / Recycle Bin; four ways to browse documents), and the current study is a dropdown in the header.
A TMF is organised by study, so the app should be too: choose a study, then work inside it.

Scope: TMF360 (`/platform`) only. Site360, ISF and Participant360 are untouched. **No new features**: every page
already exists; pages move, related pages share one link as tabs, and two pages that mix organisation and study
settings are split along that line. No database changes are expected (see 34c for the one read-only check).

Status: live on PROD 2026-10-13 (484a0cf). See Release below.

## The flow

```
Login → Studies (platform level) → choose a study → Study Dashboard (study level) → work
```

- **D153 Study in the URL.** The study workspace lives at `/platform/studies/[studyId]/[panel]` (`studyId` is the
  study's uuid, as the existing `/platform/studies/[studyId]/structure` page already uses). Refresh keeps your place,
  links can be shared, two tabs can hold two studies, and the study on screen is the study being worked in.
  `localStorage` keeps only "last study opened" (for the "Continue T003" button) and is never the source of truth.
- **D154 One-study users skip the Studies page.** A user who can see exactly one study goes straight to its Dashboard.
- **D155 No access, no workspace.** A URL for a study the user cannot see (not in their study list) returns them to
  Studies with "You do not have access to that study". RLS (`can_access_study_id`) already blocks the data.
- **D156 Login returns to the link you came from.** `/platform` after login opens Studies (or D154); a study URL
  opened while signed out opens that study after sign-in.

## The layout (D157)

| PLATFORM LEVEL | STUDY LEVEL |
|---|---|
| **STUDIES** | **OVERVIEW** |
| Studies *(landing)* — tabs: All studies · Portfolio \* | Dashboard |
| | TMF Health & Readiness |
| **ADMINISTRATION** \*\* | |
| User management *(organisation users)* | **TMF WORK** |
| TMF Configuration *(organisation settings)* | TMF Navigator — tabs: Tree · Study Story · Artifact browser |
| Bulk import *(see Q2)* | Documents |
| Releases & validation | Document Intake |
| Audit trail *(organisation-level changes)* | Study Tasks |
| | |
| | **OVERSIGHT** |
| | Gap analysis |
| | Quality checks — tabs: Quality checks · TMF Auditor |
| | Risk & oversight — tabs: Risk · Amendment tracker |
| | Inspection Mode |
| | Audit trail *(this study)* |
| | |
| | **RECORDS** |
| | Reports & exports — tabs: Reports · Report *(inspection package)* |
| | Archive — tabs: Archive & retention · Archived · Recycle Bin |
| | |
| | **STUDY SETUP** \*\* |
| | Study setup — tabs: Countries & sites · Lifecycle · Structure · TMF configuration *(this study)* |
| | Access — tabs: Study members *(see Q1)* · CRO & site access |
| | Migration & import |

**Header, both levels:** Messages · Queries · AI Specialist · avatar menu (My profile, My activity, Notifications —
see Q3) · "?" help menu (Ticket). Inside a study the header also shows the study code, phase, status, a study
switcher and "← All studies".

\* `view_portfolio` only. \*\* Same permissions as today, page by page (nothing is widened or narrowed).

Every one of the 39 current links is still reachable; the internal panel keys (`story`, `artifacts`, `recyclebin`, …)
are kept, so the tabs are thin wrappers around the existing components.

## What the code check found (2026-10-13)

These change the list we agreed in chat, so they are called out here for the owner.

1. **Bulk import creates studies.** `BulkImport.tsx` imports *studies and sites* from CSV (Part 20), across studies.
   It cannot live inside one study. → moved back to platform Administration (Q2).
2. **User management already holds study members.** `UserManagementPanel` (page.tsx ~2824) has two parts:
   organisation users (`user_roles`) and the members of the active study (`study_members`). The organisation part
   stays at platform level; the study-members part moves into the study, under Access (Q1). This is the existing
   screen split in two, not the "Study team" page that was dropped.
3. **TMF Configuration mixes both levels.** Organisation-wide: Plan settings, QC settings, Field rules, Template
   center, Organisation document types, API keys. Per study: the zone/artifact on-off list (`tmf_config` is filtered
   by `study_id`), Taxonomy migration, Zone permissions. → org parts stay at platform level; study parts become the
   "TMF configuration" tab of Study setup.
4. **Tracker is a personal setting.** `/api/v1/notification-preferences` stores the signed-in user's own report
   frequency and expiry window (`notification_preferences.user_id`). → avatar menu as "Notifications" (Q3).
5. **Messages and Ticket need a study.** Both filter `study_id = <active study>` and show nothing without one. At
   platform level they show the user's items across all studies, with the study code on each row; new messages and
   tickets are created from inside a study. Queries already works this way.
6. **Audit trail is study-only today.** `AuditTrail` reads `audit_trail` where `study_id = <study>`. The organisation
   view needs a read-only check of where organisation-level changes (user roles, org settings, AI settings) are
   recorded — `audit_trail` with no study, or `structure_audit` — before it is built (34c).
   **Checked on DEV 2026-10-13:** both the `access_audit()` trigger (user_roles, study_members) and the
   `structure_audit()` trigger (ai_settings, api_keys, document_templates, org_document_types, plan_template_items,
   health_thresholds, …) write to `audit_trail` with `org_id` set and `study_id` null for organisation-level rows. The
   existing policy "auditors read organisation trail" already lets `view_audit_trail` roles read rows with no study.
   So the organisation view is `audit_trail where org_id = <org> and study_id is null` — no schema change.
7. **No deep links to panels exist.** Emails and other pages link to `/platform` only; the panel is restored from
   `localStorage("tmf_panel")`. No redirect map is needed; `/platform` keeps working (D156).
8. **E2E tests click sidebar labels by text** (`getByText("TMF Configuration")` etc.) across ~35 files. They move to
   a shared `openPanel(page, studyId, panel)` helper that navigates by URL.

## Build steps

### 34a — Studies landing and study workspace
- Read the Next.js 16 routing docs in `node_modules/next/dist/docs/01-app` (dynamic and optional catch-all segments,
  `useParams`, `redirect`) before writing routes.
- Move the platform shell out of `app/platform/page.tsx` into a client component that takes `studyId` and `panel`
  from the URL; `/platform` renders the platform level, `/platform/studies/[studyId]/[[...panel]]` the study level.
  The existing `/structure` route keeps working (a static segment wins over the catch-all).
- Studies landing: the existing Studies panel with Portfolio as a tab; "Continue <last study>" when there is one.
- Study header (code, phase, status, switcher, "← All studies"); the header study dropdown is removed.
- D154, D155, D156.
- Sidebar split into the two levels exactly as in D157, still one link per existing panel (tabs come in 34b).

### 34b — Tabs and the two splits
- Tab wrappers: TMF Navigator, Quality checks, Risk & oversight, Reports & exports, Archive, Study setup, Access.
- Split User management (finding 2) and TMF Configuration (finding 3).
- Report page: replace its three `alert()` calls with an inline message (UI rule).

### 34c — Header and organisation audit view
- Messages, Queries, AI Specialist, avatar menu, help menu, Notifications (findings 4–5).
- Read-only SQL on DEV (finding 6), then the organisation-level Audit trail under Administration — same component,
  organisation filter. If the records live only in `structure_audit`, report back before building.
- E2E: `openPanel` helper, update the suites, full run; `screens.mjs` screenshots of both levels.

## Checks before release
- `npm run build` clean; unit tests; e2e suites (navigator, part31, post-filing, portfolio, cro-access, bulk-import,
  migration, reports, archive, qc, risk, smoke at minimum).
- Every one of the 39 links opens its page from the new layout (checklist in the e2e run).
- A non-admin (CRA) sees only Studies at platform level and 13 study links; an admin sees all.
- Opening another organisation's or an unassigned study's URL returns to Studies (D155).
- Compliance agent review (no timestamps, soft delete or audit behaviour changes expected — only navigation).

## Questions for the owner (recommendation first)
- **Q1 Study members:** the existing study-members part of User management moves into the study as a tab of
  Access, next to CRO & site access. *(Recommended — it is per study, and it is not a new page.)*
- **Q2 Bulk import:** platform level under Administration, because it creates studies. *(Recommended.)*
- **Q3 Tracker:** avatar menu as "Notifications", because it is each user's own setting; who may change it stays
  as today (TMF Lead, Sponsor Admin, System Administrator). *(Recommended.)*

## Noted, not in this part
- User management and study creation still write `user_roles` / `study_members` directly from the browser; the GxP
  rule says server logic goes through `/api/v1`. Worth its own part.
- Cron emails link to the old `tmf360-gliv.vercel.app` domain instead of www.trial360os.com.

## Release (2026-10-13)
Released on its own (33d PDF/A stays local until the converter is hosted): commit 484a0cf pushed and deployed by
Vercel from the push. No migrations. IQ on PROD 241/241. Production smoke: status ok; /platform, /trust and the new
study route 200; page health 7/7. Release recorded in system_releases (impact low). Before the push, on the release
tree: build, pre-commit and unit 55/55 pass; e2e part34 34/34, smoke 10/10 (one first-compile 404 on the structure
page, clean on rerun).
