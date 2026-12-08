# Customer SOP templates for using TMF360

Starting points for a sponsor or CRO writing its own procedures. The customer owns, adapts and approves them; Trial360
supplies them as part of onboarding (`docs/enterprise/onboarding-plan.md`). Each template says what the procedure
must decide, the steps in TMF360 (screen names as they appear in the product) and the records it leaves.
Text in *italics* is a decision for the customer. Vendor procedures (how Trial360 builds and runs the system) are
in `docs/quality/`.

Common roles: **TMF Lead** (owns the TMF), **Contributor** (CTA, CRA, CRO or site staff who file), **QC Reviewer**,
**QA**, **System Administrator**, **Inspector** (external, no account).

---

## C-01 TMF management
**Purpose:** the TMF is complete, timely and inspection-ready throughout the study.
**Decide:** *which Reference Model artifacts apply and why not (rationale); filing timeline (e.g. 30 days from
document date); completeness target per milestone; who reviews TMF Health and how often.*
**Steps:**
1. Set up the eTMF plan before first site activation: Configuration → eTMF plan, then Navigator → Apply eTMF plan.
2. Record applicability decisions per artifact with rationale (*decide whether a second person must review each
   "not applicable"*).
3. Set milestones and expected dates (Countries & sites, Study Story) so expected documents become Missing when late.
4. Review Health & readiness *weekly*; act on prioritised findings; record the review.
**Records:** eTMF plan export, applicability rationale, TMF Health snapshots, review notes.

## C-02 Document filing and indexing
**Purpose:** every record is filed once, in the right place, with correct metadata.
**Decide:** *naming convention; mandatory fields per document type; who may file in which zones.*
**Steps:**
1. Upload through Document Intake (drag-and-drop, intake e-mail address, API or template). Never e-mail documents
   around outside the system.
2. Check the duplicate warning; resolve before filing.
3. Index: artifact, title, version, dates, country/site. AI suggestions, if switched on, are checked by the filer.
4. Submit for QC when the plan requires it.
**Records:** intake record with server hash, metadata versions, audit trail.

## C-03 Quality control of TMF documents
**Purpose:** filed documents are correct, complete and legible before they become Final.
**Decide:** *which artifacts need QC; sample rate for post-approval QC; turnaround time (e.g. 5 working days).*
**Steps:**
1. QC Reviewer opens the task in Study → Tasks; compares document and metadata side by side.
2. Accept, or reject with a coded reason and comment; both need the password (electronic signature).
3. Contributor reworks rejected documents and resubmits.
4. TMF Lead reviews QC metrics *monthly* (rejection reasons, cycle time).
**Records:** QC decisions with signature, rejection reasons, QC report.

## C-04 Post-filing corrections
**Purpose:** corrections to filed records are controlled and traceable.
**Steps:** use only the document actions: reclassify (with reason), request revision (new version), delete (coded
reason; Final records need a deletion request approved by another person with an electronic signature; restore
within 180 days). Never re-upload a corrected document as a new record.
**Records:** deletion requests and approvals, reclassification and revision entries in the audit trail.

## C-05 Certified copies
**Decide:** *who may certify (designated certifiers per study); when a certified copy replaces a wet-ink original.*
**Steps:** check the copy against the original, then Certify (electronic signature bound to the file's hash). A new
file version removes the certification automatically.
**Records:** certified copy entries with signer, time and meaning.

## C-06 TMF oversight and risk review
**Decide:** *review frequency; risk weights; oversight activities per vendor (CRO) with sample size and criteria.*
**Steps:** Risk & oversight → plan oversight activities; reviewers complete the sampled reviews; open queries are
closed before the activity is completed (electronic signature).
**Records:** oversight activities, reviews, queries, signed completion.

## C-07 Inspection readiness and inspections
**Decide:** *readiness check before each inspection type; who opens inspection sessions; scope approval.*
**Steps:**
1. Run a readiness checklist (Readiness checklists) for the inspection type; close every "No".
2. Open an Inspection Mode session with the agreed scope and dates; give the inspector the link and, separately, the
   access code.
3. Answer document requests from the request queue; record what was provided.
4. After the inspection export the activity log and file it.
**Records:** completed checklist, session record, request queue, inspection log export.

## C-08 Archiving, retention and legal hold
**Decide:** *retention period per study (e.g. 25 years for EU CTR); who approves close-out and archive.*
**Steps:** set the retention policy (Archive & retention); place legal holds when required; at close-out move the
study to Closeout, then Closed (signed); create the archive package (signed) and store it per the archive policy.
**Records:** retention policy, holds, lifecycle signatures, archive package manifest.

## C-09 Migration of TMF records
**Decide:** *mapping approval; batch plan; acceptance criteria (100 % reconciled by hash).*
**Steps:** Migration & import → create a batch; load files with an index or an EMS package; verify; dry run;
resolve or exclude every exception with a reason; reconcile; the TMF Lead accepts with an electronic signature.
Keep batches within the size stated in the onboarding plan.
**Records:** mapping table, batch audit report, reconciliation, signed acceptance.

## C-10 Use of AI assistance
**Decide:** *which AI capabilities are switched on and why; evaluation before use; who reviews AI suggestions.*
**Steps:** AI assistance → switch capabilities on or off with a reason; every suggestion is reviewed by a person
before it becomes record content; review the AI recommendation log *quarterly*.
**Records:** AI switch changes (audited), recommendation log, evaluation record.

## C-11 User access management
**Decide:** *who approves access; access review frequency (e.g. quarterly); leaver deadline (e.g. same day).*
**Steps:**
1. Joiners: leadership users from User management; study users from the study (Study members); CRO users with an
   expiry date (CRO & site access); restrict to sites where needed.
2. Movers: change the role with a reason.
3. Leavers: deactivate the same day.
4. Review access *quarterly* using the user list export; record the review.
5. Require two-factor sign-in (organisation setting).
**Records:** access changes (audited), access reviews.

## C-12 Training
**Decide:** *training per role before access; refresher frequency.*
**Steps:** new users practise in a training study (training-only accounts) before production access; record
attendance and quiz results; retrain after a release marked "Re-test" or a procedure change.
**Records:** training records per user.

---

## How a customer adopts these
1. Copy the templates into the customer's document system.
2. Fill the *decisions*; adjust steps to the customer's organisation.
3. Approve through the customer's QA; train users (C-12).
4. Tell Trial360 the decisions that need configuration (eTMF plan applicability, QC sampling, retention, AI switches,
   two-factor requirement) during set-up.
