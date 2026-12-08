---
name: trial360-context
description: Trial360 OS platform context — agents, live URLs, database tables by agent, foundation pillars, build roadmap and pending work. Load at the start of every session in this repo.
---

# Trial360 OS — Context Skill

Load this at the start of every session.

## Platform Architecture
Trial360 OS has 13 agents (Research360 removed 2026-10-20):
TMF360, Site360, CTMS360, CDM360, Budget360, Connect360, Consent360,
Docu360, Vendor360, TrialFinder360, Smart360, Regulatory360, Secure360

## What Is Actually Live
| URL | Status |
|---|---|
| trial360os.com | Live — main landing |
| trial360os.com/platform | Live — TMF360 dashboard |
| trial360os.com/site360/home | Live — Site360 landing |
| trial360os.com/site360/login | Live — Site360 login |
| trial360os.com/site360 | Live — Site360 dashboard (needs rebuild to match TMF360) |
| trial360os.com/site360/isf | Live — Full ISF page (redirects to login when signed out) |
| trial360os.com/site360/book-demo | Live — Site360 demo booking |
| trial360os.com/site360/admin | Live — Site360 admin |
| trial360os.com/site360/signup | Live — Site360 signup wizard |
| trial360os.com/participant360 | Live — Participant360 portal |
| trial360os.com/participant360/login | Live — Participant login |
| trial360os.com/participant360/diary | Live — Diary flow |
| trial360os.com/book-demo | Live — TMF360 demo booking |
| trial360os.com/admin | Live — TMF360 admin |

The apex domain redirects to https://www.trial360os.com.

## Database Tables by Agent

### Shared (all agents)
organizations, user_roles, studies, participants, auth.users

### TMF360
documents, audit_trail, demo_requests, signup_tokens, tmf_config,
expected_documents, conversations, messages, support_tickets, invitations (legacy, unused),
user_invitations, trinity_chats, trinity_findings, trinity_memory, trinity_suggestions,
trinity_inspection_runs, trinity_usage, trinity_budgets, trinity_feedback (Part 42 — Trinity /trinity: lib/api/trinity.ts +
trinity-tools.ts, read-only look-up tools run as the user, [R#] proof links, monthly AI limit; legacy text keys on the older
Trinity tables: org_id/study_id as text = study code),
document_queries, document_validations,
inspection_questions, notification_preferences, notification_log,
study_checklist, study_identity, study_vault, admin_users,
document_metadata_versions, study_access_grants, study_members, role_permissions,
document_file_versions (Part 4b),
intake_items (Part 5 — **Document Intake**, the plan's "Staging Area"),
parties, persons, study_parties, study_countries, study_sites, contact_roles (Part 2b),
milestone_types, milestones (Part 2c), taxonomy tables (Part 3),
navigator_items view (Part 6), qc_reasons, file_plan_steps, workflow_settings, document_tasks,
qc_decisions, signature_events, reauth_proofs (Part 7), plan_template_items, placeholders (Part 8a),
deletion_requests, revision_requests (Part 8b), rules, findings, study_health_state, health_thresholds,
health_snapshots (Part 9), inspection_sessions, inspection_session_secrets (service only),
inspection_requests, inspection_activity (Part 11a), export_jobs (Part 11b; private "exports" bucket),
retention_policies, legal_holds (Part 11c), risk_settings, risk_factor_weights, oversight_activities (Part 11d), ai_settings, ai_recommendations (Part 12a),
import_batches, import_items, import_mappings (Part 12b), certified_copies (Part 13b).
expected_documents is legacy and closed to users — use placeholders.

Naming rule: the plan's "Staging Area" is called **Document Intake** in TMF360.
There is no `staged_documents` table — do not create one; extend `intake_items`.

### Site360
sites, site_members, site_studies, site_activation_items, staff_delegations,
staff_qualifications, ip_accountability, ip_inventory, ae_reports,
protocol_deviations, monitoring_visits, monitoring_action_items,
payment_milestones, site_tasks, site360_demo_requests, site360_signup_tokens

### ISF
isf_documents, isf_audit_trail (hash-chained, append-only), isf_queries,
isf_config (per-site details), isf_artifact_config (per-artifact settings)

### Participant360
instruments, instrument_versions, instrument_items, study_instrument_config,
participant_activities, participant_responses, participant_response_corrections,
participant_notifications, participant_journey_stages, participant_preferences

### Secure360 (tables designed, not built yet)
qms_documents, change_orders, training_assignments, training_quiz_questions,
suppliers, study_qms_links

## Foundation Pillars — All Complete (re-verified on prod + dev 2026-10-04)
- Pillar 1: Hash-chained audit trail (trigger: audit_trail_hash_chain, plus append_only / no_truncate)
- Pillar 2: File hash + duplicate detection (column: file_hash on documents)
- Pillar 3: Metadata versioning (table: document_metadata_versions, constraint uq_doc_version)
- Pillar 4: Soft delete + recycle bin (columns: deleted_at, deletion_reason on documents)
- Pillar 5: Study-level RLS (function: can_access_study — checks study_access_grants AND study_members)
- Pillar 6: Server timestamps (server-stamped lifecycle times and actors)

## Build Roadmap (Parts 1–13)
1 Urgent fixes · 2 Core foundation · 3 Taxonomy engine · 4 Records, files, versions, access ·
5 Document Intake · 6 Navigator + viewer · 7 Workflow, tasks, QC, signatures ·
8 Placeholders/completeness + post-filing ops · 9 Consistency engine + continuous readiness ·
10 Sponsor–site link · 11 Inspection Mode, reports, archive/retention, risk ·
12 AI recommendations + migration/import · 13 Validation pack + pilot

Done: Parts 1–7 (Part 6 Navigator + pdf.js viewer; Part 7 QC workflow live 2026-10-04 — see docs/part7-plan.md).
Part 8a live 2026-10-04: eTMF plan (plan_template_items), placeholders (expected artifacts) with
auto-fulfilment, completeness = Final ÷ all five statuses; Incomplete = record with no file.
Part 8b live 2026-10-04: post-filing ops. Deletes/restores only via delete_document /
restore_document (coded reason; 180-day restore); Final docs need a deletion_requests row approved
by someone else with an e-signature; reclassify_document; request_revision (file as Final with
attestation, or collaboration → Draft → POST /documents/:id/file → QC); metadata snapshots taken by
the database (documents_snapshot_metadata). Final metadata can't be edited by writing the row.
Part 9 live 2026-10-04: rules engine (rules, findings, evaluate_study) + TMF Health & Readiness panel
(5 dimensions, thresholds, site drill-down, prioritized findings with factors, daily cron /api/cron/health
for snapshots). Studies are marked dirty by triggers and re-evaluated when Health opens. Add a rule =
new branch in evaluate_study + row in rules (bump version). Next: Part 10 (Sponsor–site link).

Part 10 (sponsor–site exchange) is ON HOLD on branch part10-on-hold (DEV-only migration 20261021000001);
the user plans ISF changes — do not build on site360/isf.
Part 11 live 2026-10-05 (docs/part11-plan.md D27–D37):
- 11a Inspection Mode: inspectors have NO account; secret link (#t= fragment) + access code, SHA-256 only;
  /api/v1/inspect/* checks inspection_auth() every call; scope enforced ONLY in inspection_in_scope()/
  inspection_documents()/inspection_document() (security definer, service role). Portal /inspect.
- 11b Reports & exports: lib/xlsx.ts, lib/api/reports.ts (7 Excel reports), ZIP export jobs (lib/api/exporter.ts,
  inBackground() = next/server after()). access_audit triggers on user_roles/study_members/study_access_grants.
  audit_trail is readable org-wide by view_audit_trail roles (policy "auditors read organisation trail").
- 11c close_study/reopen_study (signed), closed-study guard triggers make the study read-only (flag
  app.study_lifecycle), legal holds block deletes, create_archive_job (signed) → all versions + audit + manifest.
  No purge ever (Rule 9 wins over RET-06).
- 11d risk_events(study) → lib/api/risk.ts scores (Σ weight × events × impact) with explanations; oversight
  activities completed only via complete_oversight() (signed). signature_events has study_id/export_job_id.

Part 12 live 2026-10-05 (docs/part12-plan.md D38–D45): AI only via server (lib/api/ai.ts, model claude-opus-5-5 or
TMF_AI_MODEL; setModelRunner stubs it in tests), per-org switches in ai_settings, every output an immutable
ai_recommendations row settled at filing. Migration via import batches (staging <org>/import/<batch>/, server re-hash,
dry run, exceptions, reconcile, signed accept_import with documents.provenance). next.config serverExternalPackages pdfjs-dist.
Part 13 live 2026-10-05 (docs/part13-plan.md): docs/validation/* (validation plan, protocol, pilot, SOP outlines),
scripts/traceability.mjs, scripts/iq-check.sql (run on PROD each release), scripts/oq-run.mjs, PQ reference study test,
authorization-boundaries persona test, certified copies (certify_document, signed). Remaining = owner actions
(signatures, SOPs, training, restore drill, pen test, pilot partner) + "Not built" items in coverage-notes.csv.

Parts 15–20 (Enterprise Development Plan v1.0; built on DEV 2026-10-06, not yet on PROD — docs/part15-20-plan.md,
review in docs/enterprise-plan-review.md, owner actions in docs/enterprise/readiness-checklist.md; requirements ENT-01..13):
- 15 countries (ISO reference: name, region, regulator; FK from study_countries/parties), parties.city/address/institution_type,
  study_sites target/actual_enrollment, FPI milestones, views study_country_summary + structure_completeness (security invoker),
  lib/api/hierarchy.ts, Countries & sites panel. Sites are parties — never touch Site360 `sites`.
- 16 Portfolio (permission view_portfolio; lib/api/portfolio.ts; reuses health_snapshots; Excel export).
- 17 CRO access on study_members (party_id = CRO, expires_at; can_access_study ignores expired). study_members locked down
  (read in org, write invite_users, no delete in sponsor orgs; ISF keys memberships by studies.id — guard accepts both).
  studies SELECT in sponsor orgs = accessible studies only.
- 18 studies.lifecycle_status Planning→Startup→Active→Closeout→Closed→Archived via transition_study() (signed Closed/Archived,
  close only from Closeout, Archived final, reopen → Closeout); study_lifecycle_events; study_banner_state(); studies UPDATE needs edit_study;
  studies.status mirrors lifecycle and cannot be written directly.
- 19 protocol_amendments + amendment_site_acknowledgements (register_amendment on Final 02.01.02 Protocol / 02.01.04 Amendment;
  acknowledge_amendment, record_reconsent; can_act_for_site = editor or current site contact by email).
- 20 bulk CSV import (lib/csv.ts, lib/api/bulkimport.ts, import_studies/import_sites security invoker); unique studies(org_id, study_id).
Parts 14–21 live on PROD 2026-10-06. Part 22 (docs/part22-plan.md, D66–D70): artifact_field_rules + custom_metadata on
intake_items/documents, metadata_gaps() enforced in file_intake_item and documents_required_fields_guard (Under Review);
lib/unsaved.ts guard (page.tsx asks before panel switch); document_annotations via add_annotation/resolve_annotation,
viewer side panel (DocumentSidePanel.tsx, Notes + Fields; team viewer only). Part 22 live on PROD 2026-10-06.
Part 23 (docs/part23-plan.md, D71–D75): documents.document_number (trigger documents_zz_number, counters table,
immutable; navigator doc_ref = it); artifact_field_rules.title_pattern + lib/titlepattern.ts; document_templates
(<org>/templates/<hash>.<ext>) + add_intake_from_template (intake source 'template', stamped copy, lib/api/templates.ts);
document_renditions (lib/api/renditions.ts afterNewFiles = text index + derived files; OCR = ai feature 'ocr', off by
default; document_text.status 'ocr'); studies.is_training + user_roles.training_only (can_access_study checks it first;
set_study_training / set_user_training only). Fixture cleanup deletes document_number_counters before organisations.
Part 23 live on PROD 2026-10-11 (46f6f6d). 8 legacy PROD documents (study "tinv", 2026-06-27) have org_id null and no number.
Part 24 (docs/part24-plan.md, D76–D83): intake/documents author, received_date, received_as_certified_copy, milestone_id
(+ intake expiry_date; notes 64k); intake preview route (service-signed); list view + CSV export; org_security_settings.
idle_timeout_minutes + IdleSignOut.tsx; lib/api/files.ts checkFileVersion/recheckFiles (nightly, DI-07); roles 'Super User'
(in can_access_study admin shortcut, read-only) and 'Trial Administrator' (role check constraint is named valid_role);
/activity + MyActivity.tsx. Part 24 live on PROD 2026-10-11 (a4b3728); 77 old root patch scripts removed (40dd84c).
Part 25 (docs/part25-plan.md, D84–D88): study_members.site_ids (null = whole study); study_site_scope()/site_scope_ok()/
site_scope_ok_id() in read policies of documents, document_file_versions (now follows documents), placeholders, intake,
findings and can_read_document_file; documents_site_scope_guard on insert/scope change. Admin roles, Super User, grants and
any unrestricted membership row are never restricted. UI: SiteAccess.tsx in "CRO & site access"; PATCH /study-members/:id set_sites.
Part 25 live on PROD 2026-10-11 (124bf51). Part 26 (docs/part26-plan.md, D89–D95): requirements.csv now has the
Baseline wording; coverage-notes.csv reviewed for all 214 IDs (Baseline PDF: C:/Users/rohit/Videos/Captures/
eTMF_Development_Plan_v0.2_Baseline.pdf). Correct IDs: site access = USR-06, zones = USR-04, unblinding approver = USR-05,
Super User = USR-02, Trial Admin = USR-03, blinding = REG-10, certified copies = REG-09, full-text = NAV-07, timeline =
WFL-02, risk = RSK-xx, oversight list = OVS-01. *_for(p_user, …) variants + document_visible_to(); duplicate warnings hide
records the uploader can't read; reassign checks assignee visibility; new file clears certified_copy; Collaboration
step (file_plan_steps/document_tasks 'collaboration', complete_collaboration_task, POST /tasks/:id/collaborate);
org_document_types (+ intake/documents org_document_type_id); api_keys (hash not readable) + /api/v1/ingest/* (X-API-Key)
and docs/api/ingestion.md. Part 26 live on PROD 2026-10-11 (b971939).
Part 27 (docs/part27-plan.md, D96–D105): Trial Administrator = read-only documents + delete_document (no upload/submit);
user_notifications (server-written; header bell via /me/notifications, badge via /me/tasks-count, HeaderNotices.tsx);
lib/api/notify.ts notifyOverdueTasks (nightly, task_overdue_recipients, document_tasks.overdue_notified_at);
user_roles.display_name; studies.product_name/sponsor_code/certify_designated_only; study_certifiers; navigator_items
link_count (+ density, recent searches, column search); health_thresholds.study_id (study wins; HealthThresholds.tsx);
ZIP metadata certification columns; QC task shows ai_flags. Part 27 live on PROD 2026-10-11 (b691fb5).
Part 28 (docs/part28-plan.md, D106–D113): oversight_activities criteria/sample_percent/review_days/rationale_type/initiated_*;
oversight_reviews + oversight_queries (writes only via initiate_oversight, complete_oversight_review, close_oversight_query;
oversight_matching/oversight_preview respect document_visible_to); complete_oversight needs all reviews done + queries closed.
planned_steps jsonb on intake_items/documents (validate_planned_steps, planned_steps_guard: Draft only), open_qc_task uses it,
sync_document_file_plan. task_group_members (WFL-06). studyHealth returns taxonomy; health_snapshots.scopes (snapshotScopes).
signature_matrix (reference data, migration only; qc-config GET). UI: OversightPlan.tsx, StepPlan.tsx, NodeMenu.tsx. Part 28 live on PROD 2026-10-11 (fc21d58).
Part 29 (docs/part29-plan.md, D114–D119): navigator_saved_views (owner-only RLS, soft remove, guard stamps times; routes
/studies/:id/saved-views, /saved-views/:id, /saved-views/:id/remove; lib/api/savedViews.ts; NavigatorViews.tsx); column order
(Navigator columns array is the order; export takes columns); /documents/:id/risk (RSK-04); summary route returns qc_flags +
metadata (lib/api/ai.ts preQcFlags, also used by the task route); New study intake alias (STU-01); ModuleLauncher.tsx (PLT-02).
Part 30 (docs/part30-plan.md, D120–D121): lib/officePreview.ts (jszip + fast-xml-parser, values kept as text, 25 MB / 20k-row caps)
→ OfficeView.tsx in DocumentViewer (kind "office"); certify_documents(uuid[] …) consumes one batch proof and derives a
single-use proof per document for certify_document; route POST /studies/:id/certify-batch; BulkCertifyForm in Navigator.
Part 31 Study Story (docs/part31-plan.md, D122–D129): computed view, no event table. story_steps + story_step_artifacts
(global reference data, RM 3.3.1 unique IDs; Feasibility→Selection→Contract→Regulatory (country)→Ethics→SIV→Activation→FPI);
expected dates = milestones.planned_date (new site types SITE_FEASIBILITY/CONTRACT/ETHICS_APPROVAL/INITIATION_VISIT);
evidence = placeholders at that scope (story_expect, security invoker; link_placeholder). lib/api/story.ts (buildStory pure,
loadStory), lib/api/storyActions.ts; routes /studies/:id/story (+ /link, /unlink, /expect, /history); StudyStory.tsx;
DocumentIntake `preset` prop. Part 31 live on PROD 2026-10-12 (d11e10f).
Part 32 Trust Library (docs/part32-plan.md, D130–D146), live on PROD 2026-10-12 (87d08fa; IQ 239/239):
- 32a–c: docs/trust/question-bank.csv (client-neutral due-diligence answers with evidence); lib/trust.ts +
  scripts/trust-check.mjs = pre-commit step 7 (an "Available" answer citing a not-built requirement or a missing file
  fails); docs/trust/*.md evidence docs (Part 11 matrix, Annex 11/ALCOA+, standards, responsibility matrix, security
  architecture, exit, release management, AI, roadmap); scripts/trust-response.mjs clients/<client> and
  scripts/trust-pack.mjs. Client questionnaires live in git-ignored clients/ (never commit them).
- 32e Part 11 hardening: TMF360 sign-in goes through POST /api/auth/sign-in (counts failures, password expiry);
  lib/api/lockout.ts (auth_attempts, account_lock_events, Supabase ban, admin notices; only invalid_credentials counts);
  lib/api/signing.ts: reauthenticate() first requires the e-signature statement (esignature_acknowledgements) and this
  session's identity (signing_sessions by JWT session_id) → 428 signing_identity_required; apiFetch shows
  SigningIdentityDialog and retries once. Admins never set passwords (POST /users/:id/password-reset link; /unlock);
  /platform/reset-password; security headers in next.config.ts. Test fixtures pre-confirm signing (signingReady:false
  to opt out); signing e2e scripts call tests/e2e/signing.mjs answerSigningIdentity().
- 32d: GET /api/status, POST /api/inbound/resend (Svix-signed), system_releases + Releases panel (POST by platform
  operators with impact none/low/retest + IQ result), public /trust + trust_requests.
Part 33 (docs/part33-plan.md, D147–D151) live on PROD 2026-10-12 (6a52d65; IQ 241/241): EMS v1.0.2 conformance verified;
studies.product_type via set_study_product_type() (switches device-only artifacts 02.01.10/05.02.19 in tmf_config);
plan_template_items.applies_to filtered in generate_placeholders(); install_device_pack(reason) = 12 org document types
+ 2 device plan items; documents.checked_out_by/at/note with documents_checkout_guard and checkout_document /
checkin_document / release_checkout (POST /documents/:id/checkout; new file by holder checks in). PDF/A (33d) pending
owner choice of converter.

Part 34 (docs/part34-plan.md, D153–D157) live on PROD 2026-10-13 (484a0cf; IQ 241/241; no DB change): study-first
navigation. /platform = Studies landing (platform level: Studies, Administration incl. org audit trail = audit_trail
rows with study_id null); /platform/studies/<uuid>/<panel> = study workspace (route [[...panel]] renders the same
shell); platform pages /platform?view=<panel>. PLATFORM_PANELS / PERSONAL_PANELS / STUDY_PANELS and the TABS groups
live at the top of app/platform/page.tsx. One-study users skip Studies. Personal pages are header menus. E2E suites
open pages with tests/e2e/lib/nav.mjs openPanel(page, "<old label>").

Part 35 (docs/part35-plan.md, D158–D165) live on PROD 2026-10-13 (ad937d3; IQ 241/241; no DB change): leadership
users vs study users. Leadership = ALL_STUDY_ROLES (lib/api/cro.ts; sees every study), invited only at platform level
(POST /api/v1/invitations refuses study roles for sponsor orgs). Study users (STUDY_ROLES) are invited from the study:
POST /api/v1/studies/:id/team (new email → invitation with study_code; existing org user → study_members row; refuses
leadership roles/accounts); GET lists members, pending invites, leadership read-only. Removal = PATCH
/study-members/:id revoke. /studies/:id/members is the separate Part 25 site-access list. GET /api/v1/users/access
feeds the User management Access column. UI: app/platform/StudyMembers.tsx (Access → Study members).

Part 38 (docs/part38-plan.md, D1–D8) live on PROD 2026-10-21: Trial360 blog. Public /blog and /blog/[slug] (server
rendered, ISR 1h + revalidatePath on publish), app/sitemap.ts, app/robots.ts; editor at /blog/write (own sign-in via
/api/auth/sign-in). Tables blog_authors (writer|editor; admin_users are always editors), blog_posts (draft →
in_review → published, row_version, soft delete), blog_post_revisions (append-only); bucket blog-images (public).
Platform content: no org_id, no audit_trail. Rules in blog_posts_guard + RLS; API /api/v1/blog/* via
requireBlogAuthor. Markdown via lib/blog.ts renderMarkdown (raw HTML escaped). Tests: part38 integration, blog unit,
tests/e2e/blog.mjs.

Header release 2026-10-13 (80f9ed5; IQ 241/241; no DB change): Trial360 logo (/favicon.ico) links to /platform in place of
the module launcher (ModuleLauncher.tsx removed; PLT-02 recorded Not built); inside a study the header shows the study
code (aria-label "Current study"), no dropdown — other studies open from Studies.
Header release 2 (021cadc, 2026-10-14): Tasks, Messages, Queries and AI Specialist show inside a study only; platform
level header = logo, notifications bell, Help, account menu (HeaderNotices showTasks prop).

Part 7 rules: a document reaches Under Review only via submit_for_qc() and Approved only via
complete_qc_task() (trigger documents_workflow_guard). QC decisions need a password re-check in the
API (lib/api/qc.ts reauthenticate → single-use reauth_proofs row) and write append-only
signature_events + qc_decisions. Never write documents.status/approved_*/rejected_* from the browser.

## Pending Work — In Priority Order

### CRITICAL — confirmed done 2026-10-04
1. ~~3 SQL fixes~~ — audit_trail.org_id, can_access_study checks study_members, uq_doc_version: all present on prod and dev.

### TMF360 UPDATES (from Montrium teardown + dev plan) → mapped to roadmap parts
2. ~~Staging Area~~ — built as Document Intake (Part 5); duplicate warning by hash and file name + Blocked/Warning badges done (Part 5b).

Built 2026-11-11 (local, DEV only until released): per-user rate limits (rate_events/rate_take, lib/api/ratelimit.ts),
report-only CSP (lib/csp.ts, /api/csp-report), SBOM (npm run sbom), Fix 11 multi-part export packages
(export_job_parts, docs/fix11-multipart-plan.md "As built").
3. ~~Embedded PDF viewer~~ — done in Part 6c (pdf.js, logged download/print)
4. ~~Explainable risk scoring~~ — done (Part 11d)
5. ~~Placeholder + completeness formula (PLC-06)~~ — done in Part 8a
6. ~~Two-stage QC (Inbound + Post-Approval)~~ — done in Part 7
7. Process-zone permissions (None/Read-only/Contribute/Unblinded per zone 01-11)
8. ~~Inspector group + view~~ — done as Inspection Mode sessions (Part 11a)
9. ~~File Plan workflow engine~~ — done in Part 7 (QC steps; Collaboration step not built)
10. ~~ZIP export in Reference Model folder structure~~ — done (Part 11b)
11. Signpost records
12. Typed artifact linking (no 15-link cap)
13. AI metadata extraction (feeds indexing form) (Part 12)
14. ~~Retention + legal hold~~ — done (Part 11c)

### SITE360
15. Rebuild app/site360/page.tsx to match TMF360 exactly
16. Add Study feature inside Site360 Studies panel

### OTHER AGENTS
17. Participant360 — wire diary tab
18. Secure360 — Phase 1 build
19. Platform nav — add Site360 link

## Supabase Import Paths
- app/platform/page.tsx → ../../lib/supabase
- app/site360/page.tsx → ../../lib/supabase
- app/site360/isf/page.tsx → ../../../lib/supabase (folder renamed to lowercase `isf` on disk 2026-10-27 to match git and Vercel; the ISF is several files: see docs/isf/plan.md)
- app/site360/book-demo/page.tsx → ../../../lib/supabase
- app/site360/login/page.tsx → ../../../lib/supabase
- app/site360/signup/page.tsx → ../../../lib/supabase
- app/participant360/page.tsx → ../../lib/supabase

New TMF360 server work goes through `/api/v1/*` route handlers (lib/api: bearer-token auth as the user, zod, error model, audit) — see docs/api-conventions.md.
