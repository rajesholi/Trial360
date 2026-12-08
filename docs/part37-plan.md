# Part 37 — Sign360 on its own, with signers from other organisations

Why: in a trial the signatures that matter cross organisations — a sponsor or CRO sends a 1572, a protocol signature
page or an agreement to a site, and the investigator signs. Part 36a signs only inside one organisation and only from
the TMF360 study workspace. Part 37 makes Sign360 its own module (like Site360): its own sign-in and inbox, requests
that need not belong to a study, and signers from outside the sender's organisation.

Status: owner decisions 2026-10-21 — first customers are sponsors and CROs sending to sites; the standalone app and
external signers ship together; Part 36a goes live first. The PAdES seal (36b) stays on hold until the certificate is
bought; it should be in place before Sign360 is **sold** on its own (open system, 11.30).


**Built on DEV 2026-10-21 (37a + 37b):** migration 20261129000001 on DEV; integration part36a (15) and part37a (9), e2e
part36.mjs and part37.mjs pass. PROD migration and release pending.

**Changes against this plan (decided while building):**
- No new "Sign360 Sender" role and no new permission yet: senders need `upload_document`, as before. A new role
  touches the role matrix everywhere; it waits until an organisation uses Sign360 without TMF360 (D182 revised).
- The e-signature statement is now v2 and names Trial360 OS (including TMF360 and Sign360): a Sign360-only signer
  never uses TMF360. Every user accepts it once more at their next signature.
- Signers with no organisation get a fixed 30-minute idle sign-out (there are no organisation settings to read).
- Password reset started from Sign360 returns to the Sign360 sign-in (`?app=sign360`).
## Slices
- **37a — data and API:** optional study, Sign360 permission, external signer invitations, signer access across
  organisations, hand-off to TMF360 through a TMF360-owned receiving function.
- **37b — standalone app:** `/sign360/login`, `/sign360` (inbox), `/sign360/new`, `/sign360/r/<id>`,
  `/sign360/invite` (accept an invitation); `public/sign360.html` gets a real Sign in.
- **37c — verification:** integration and e2e tests (sponsor sends to a site investigator with no Trial360 account),
  traceability (ESN-10 Built), trust documents, public page badges.

## What changes
- **Database (DEV first, then PROD):** migration `20261129000001_part37a_sign360_standalone.sql`
  - `sign_requests.study_id` / `study_code` become optional; `sign_requests.handoff` (`none` / `tmf360`).
  - `sign_signers.kind` (`member` / `external`), `identity_basis` (how the sender knows the external signer).
  - `sign_invitations` (token hash only, single use, 7-day expiry; service role only).
  - Permission `send_for_signature` (in `lib/permissions.ts` and `role_permissions`): every role that may upload
    documents, plus a new role **Sign360 Sender** that may only send and sign.
  - `sign360_can_see`: sender's organisation (sender, administrators) **or** the signer themselves, whatever their
    organisation. `sign360_create_request` takes an optional study and external signers.
  - Sign360 functions stop writing TMF360's `audit_trail`; `sign_events` is Sign360's audit trail. TMF360 records
    the hand-off in its own audit trail when it receives the signed copy.
- **API:** `GET/POST /api/v1/sign360/requests` (organisation level, optional `study_id`), `GET /api/v1/sign360/signers`
  (members) , `POST /api/v1/sign360/invitations/accept`; the request routes from 36a work for external signers.
  `requireSigner()` = an authenticated user who may have no role in any organisation.
- **TMF360:** `lib/api/receive.ts` — `receiveSignedCopy()` registers a signed copy as a verified intake item in the
  linked study and audits it (the ingest route's logic, shared). The TMF360 Sign360 panel keeps working on the same API.

## Decisions
- **D180 One engine, two front ends.** `sign_*` tables, functions and PDF stamping belong to Sign360 (this reverses
  D170's "owned by TMF360"). The TMF360 study panel and the standalone app are clients of the same API.
- **D181 Organisation first, study optional.** A request belongs to the sender's organisation. Linking a study is
  optional; only a linked request is handed to TMF360.
- **D182 Who sends.** Users with `send_for_signature`: the roles that can upload documents, and the new Sign360 Sender
  role for organisations that use Sign360 without TMF360.
- **D183 External signers (11.100(b), 11.30).** The sender gives the signer's name, e-mail and how they know them
  (e.g. "PI of site 104 per the 1572"); this identity basis is recorded. The server creates the account if none exists
  and e-mails a single-use link (token stored as SHA-256, 7 days). The signer proves control of the address by
  opening it and sets their own password; an existing Trial360 user signs in with their own password. Before the first
  signature of a session every signer confirms user ID and password and accepts the e-signature statement (Part 32e).
  Never link-only signing.
- **D184 What an external signer sees.** Only requests they are a signer on: the document, the signers and the
  event log — nothing else of the sender's organisation. They do not join it.
- **D185 Hand-off.** A completed request linked to a study goes to TMF360 through `receiveSignedCopy()` (verified
  intake item, TMF360 audit entry). Every signed copy is also kept in Sign360 (`<org>/sign360/signed/<sha256>.pdf`),
  never deleted, downloadable by sender, signers and administrators.
- **D186 Notices.** E-mail to every signer; in-app notices only for members of the sender's organisation.
- **D187 Account protection.** External signers get the same lockout, password expiry and signing identity checks;
  organisation two-factor rules do not apply to them (they have no organisation in Trial360).
