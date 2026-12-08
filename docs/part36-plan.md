# Part 36 — Sign360: electronic signatures for clinical-trial documents

Why: sponsors, CROs and sites sign 1572s, protocol signature pages, delegation logs and agreements in general tools
(DocuSign, wet ink), then file the result by hand. Sign360 signs them under the Part 11 controls TMF360 already has and
files the signed copy into the TMF itself. Regulatory basis: `docs/trust/sign360-regulatory.md` (proposed ESN-01..12).

Status: owner decisions confirmed 2026-10-21 (name Sign360; account holders first; own `sign_*` tables). **36a built on
DEV 2026-10-21** (15 integration, 6 unit, e2e pass); PROD migration and release pending owner approval.

## Slices
- **36a (this build):** TMF360 account holders sign PDFs inside a study. Upload, place signature fields, signing order
  and meaning, password per signature, stamped PDF + certificate of completion, SHA-256, filed to Document Intake.
- **36b:** PAdES digital seal + RFC 3161 timestamp (needs a document-signing certificate — owner purchase), long-term
  validation, PDF/A (with Part 33d converter choice). **On hold:** certificate purchase deferred by the owner
  (2026-10-21); candidate SSL.com OV document signing + eSigner eSealing (CSC API).
- **36c:** external signers (invited account: e-mail code + own password + statement; never link-only), reminders,
  expiry, templates and bulk send (e.g. one 1572 to many sites).
- **36d:** Site360 hand-off to the ISF (after Part 10 sponsor–site exchange is unblocked).
- Later, on client demand: qualified signatures (QES) through a qualified trust service provider.

## What changes (36a)
- **Database (DEV first, then PROD):** migration `20261128000001_part36a_sign360.sql`
  - `sign_requests`, `sign_signers`, `sign_fields`, `sign_events` (hash-chained per request, append-only).
  - Functions: `sign360_can_see`, `sign360_signer_candidates`, `sign360_create_request`, `sign360_sign`,
    `sign360_decline`, `sign360_void`, `sign360_complete` (service only), `verify_sign360_events`.
  - `intake_items.source` gains `'sign360'`; `user_notifications.kind` gains `'signature_request'`, `'signature_update'`.
- **API:** `GET/POST /api/v1/studies/:id/sign-requests`, `GET /api/v1/studies/:id/sign-signers`,
  `GET /api/v1/sign-requests/:id`, `GET /api/v1/sign-requests/:id/file`, `POST /api/v1/sign-requests/:id/sign`,
  `.../decline`, `.../void`. Server logic in `lib/api/sign360.ts`; PDF stamping in `lib/sign360/pdf.ts`.
- **UI:** study panel "Sign360" (`app/platform/Sign360.tsx`) — list, new request with field placement on rendered
  pages (pdf.js), detail with sign / decline / void, event log, signed copy.
- **Tests:** `tests/unit/sign360-pdf.test.ts`, `tests/integration/part36a.test.ts`.

## Decisions
- **D170 Own tables, TMF360 identity.** Sign360 keeps its records in `sign_*` tables (Rule 2: no shared tables with
  Site360). In 36a Sign360 runs inside the TMF360 study workspace, so `sign_*` belong to TMF360 under the agent-isolation
  rule and the hand-off writes `intake_items` the way e-mail intake and the ingest API do. The Site360 copy (36d) goes
  through the sponsor–site exchange, never by writing `isf_*` tables. 36a signers are active users of the study's organisation who can access the study; identity, password
  controls and the e-signature statement are the Part 32e ones (`requireSigningIdentity`, `reauthenticate`).
- **D171 Writes only through functions.** Users can only read `sign_*` rows; every change goes through a security
  definer function that checks access, order and state, stamps server time and writes the event. Who can see a request:
  its sender, its signers, and organisation administrators (`manage_roles`), all only with study access.
- **D172 Source integrity before anyone signs.** The browser stores the PDF at `<org>/sign360/<sha256>.pdf`; the
  server re-hashes it and only then marks the request sent (`source_verified`). A request created around the API never
  becomes signable. The source is re-hashed again before stamping.
- **D173 Signing order.** Signers with the lowest open position sign first; equal positions sign in parallel. Enforced
  in `sign360_sign`, not the browser (11.10(f)).
- **D174 A signature (11.50, 11.70, 11.200).** Password re-check → single-use `reauth_proofs` row (purpose
  `sign360_signature`) consumed by `sign360_sign`. The database records printed name, e-mail, meaning, server time and a
  signature hash = SHA-256(request id | source SHA-256 | signer id | meaning | signed at), binding the signature to the
  exact bytes reviewed.
- **D175 Signed copy.** When the last signer signs, the server stamps each field with name, meaning and UTC time,
  appends a certificate of completion (document, source hash, each signature with its hash, full event log), stores the
  result at `<org>/<study>/<sha256>.pdf`, creates a verified intake item (`source = 'sign360'`, title and artifact from
  the request) and completes the request with the final hash. Filing stays a person's decision in Document Intake.
- **D176 Decline and void.** Any open signer may decline with a reason; the sender or an administrator may void an
  open request with a reason. Both are final. Nothing is ever deleted.
- **D177 Event log.** `sign_events` is append-only and hash-chained per request (same construction as
  `isf_audit_trail`), verified by `verify_sign360_events(request)`. Events: created, sent, viewed, signed, declined,
  voided, completed, filed. Request actions are also written to `audit_trail`.
- **D178 Honest scope on the public page.** `public/sign360.html` keeps Planned badges until each control is built and
  traced; the PAdES seal and external signers stay Planned after 36a.
