# Participant management: research notes (2026-12-05)

Owner asked on 2026-12-05 for internet research on participant management, to decide what Site360 should add.
Used for `docs/part65-plan.md`. Vendor pages are marketing; the ICH, FDA and OHRP documents are the authority.

## Findings

1. **Essential records (ICH E6(R3) Appendix C).** The site keeps the signed and dated consent forms, the participant
   identification code list and enrolment log, the consent materials (with translations) and the completed screening
   log (everyone screened, enrolled or not). The investigator confirms consent was obtained before participation.
   The table is not exhaustive. The identification code list stays at the site (investigator file only).
2. **Consent version tracking.** eConsent and site systems record, per participant, which consent version was signed,
   on what date, and whether a re-consent is due. Sites should see only the latest approved version and a list of who
   still needs to re-consent. FDA does not define "re-consent": the IRB decides when it is needed.
3. **Withdrawal (FDA 2008 guidance, OHRP 2010).** Data collected before withdrawal stays in the study. Stopping the
   study treatment is different from stopping follow-up. If the participant does not agree to further follow-up, the
   site must not access their records for the study. Protocols and consent forms should say what withdrawal means.
4. **Eligibility.** Not a regulatory requirement, but recommended: a study-specific inclusion/exclusion checklist,
   matching the current protocol version, reviewed and signed by the PI or a delegated sub-investigator before
   enrolment or randomisation, with source documents behind it. Missing eligibility proof is the most common audit
   finding (BRANY QA).
5. **Site CTMS subject features.** Pre-screening and referral logs, screening and enrolment logs, visit tracking against
   the protocol schedule (operational status only; clinical data lives in the EDC), payments triggered by completed
   visits, Part 11 audit trail.
6. **Visit windows.** Systems hold a window per visit and mark visits in window, out of window (done after the window
   closed) or missed (the next window opened first). Some protocols require an out-of-window form (ideal date, actual
   date, reason).
7. **Participant stipends.** 85 to 90% of trials pay stipends or travel refunds, usually by reloadable card (Greenphire
   ClinCard, now owned by Suvoda). Per-visit payment from the participant's profile, second-person approval at some
   institutions, caps and tax reporting thresholds are institution-specific.

## Sources

Regulation and guidance
- ICH E6(R3) Step 4 guideline: https://database.ich.org/sites/default/files/ICH_E6(R3)_Step4_FinalGuideline_2025_0106.pdf
- ICH E6(R3) Step 5 (EMA): https://www.ema.europa.eu/en/documents/scientific-guideline/ich-e6-r3-guideline-good-clinical-practice-gcp-step-5_en.pdf
- FDA E6(R3) guidance: https://www.fda.gov/media/169090/download
- ICH E6(R3) Appendix C (ichgcp.net): https://ichgcp.net/appendix-c-ich-e6-r3
- Essential documents, E6(R3) (GCP blog): https://gcpblog.org/essential-documents-in-a-clinical-trial/
- ICH GCP audit preparation guide: https://pharmaeducenter.com/blog/ich-gcp-audit-preparation-guide/
- ISF essential documents checklist (UK): https://aq-trials.com/isf-essential-documents-checklist/
- FDA, Data Retention When Subjects Withdraw (2008): https://www.fda.gov/regulatory-information/search-fda-guidance-documents/data-retention-when-subjects-withdraw-fda-regulated-clinical-trials
- FDA guidance PDF: https://www.fda.gov/media/75138/download
- OHRP guidance on withdrawal of subjects: https://www.hhs.gov/ohrp/regulations-and-policy/guidance/guidance-on-withdrawal-of-subject/
- Utah IRB, withdrawing from FDA-regulated trials: https://irb.utah.edu/guidance/repository/fda-requirements-guidance/withdraw-clinical-trials/
- Columbia HRPO withdrawal guidance: https://research.columbia.edu/sites/default/files/content/HRPO/360%20WithdrawalofSubjectsGuidance4.4.2018.pdf

Consent
- CASRAI, eConsent: https://www.casrai.org/dictionary/term/econsent
- Vanderbilt IRB, electronic consent: https://www.vumc.org/irb/electronic-consent
- Yale eConsent guidance (2025): https://research-support.yale.edu/sites/default/files/2025-08/eConsent%20Guidance_FINAL_20250331.pdf
- Boston University eConsent guidance: https://www.bumc.bu.edu/crro/files/2025/02/Non-Exempt-eConsent-Guidance_2.0_02-27-25.pdf
- CWRU eConsent guidance: https://case.edu/research/sites/default/files/2024-12/CWRU-HRPP-Guidance-for-eConsent.pdf
- UConn eConsent framework: https://health.uconn.edu/clinical-research-center/wp-content/uploads/sites/50/2024/08/e-Consent-Framework-PDF-Snapshot-Guide-1.pdf

Eligibility
- Utah research compliance, tip of the month (Jan 2025): https://qualitycompliance.research.utah.edu/_resources/documents/tip-of-the-month/january_2025_tip_of_the_month.docx
- Emory CTAC guidebook, eligibility: https://ctac.emory.edu/guidebook/eligibility.html
- BRANY QA, eligibility criteria: https://www.brany.com/7828-2/
- SWOG chart review guidance: https://swog.org/PtChartReviewGuidance
- University of Alberta, data review and sign-off: https://help.redcap.ualberta.ca/policy-procedure/clinical-trials/data-review-sign-off
- UAMS clinical research documents: https://research.uams.edu/irb/wp-content/uploads/sites/9/2024/11/Clinical-Research-Documents.pdf

Site CTMS and visits
- CASRAI, Clinical Conductor: https://casrai.org/guides/clinical-conductor
- CASRAI, what a CTMS does: https://casrai.org/guides/clinical-trial-management-system
- RealTime, what is a CTMS: https://realtime-eclinical.com/2024/02/14/what-is-a-clinical-trial-management-system-ctms/
- Clinion, CTMS guide: https://www.clinion.com/insight/what-is-ctms-a-complete-guide-for-researchers/
- SimpleTrials, what is a CTMS: https://www.simpletrials.com/what-is-a-ctms
- Coordinare CTMS: https://ctms.coordinare.co/
- Oracle IRT, visit schedule configuration: https://docs.oracle.com/en/industries/health-sciences/irt-cloud/admin-guide/170053.htm
- University of Arizona, out-of-window visits: https://research.arizona.edu/sites/default/files/2026-06/Out-of-Window-Visits.pdf

Participant payments
- Brown, using ClinCard: https://controller.brown.edu/accounts-payable/clincard/using-clincard-system
- Brown, ClinCard overview: https://controller.brown.edu/accounts-payable/clincard/clincard-overview-and-guidelines
- Penn, Greenphire: https://www.med.upenn.edu/spcrp/greenphire
- Rutgers, ClinCard: https://clinicaltrials.rbhs.rutgers.edu/?p=12787
- Drexel ClinCard program: https://drexel.edu/research/resources/ClinCard
- Applied Clinical Trials, reimbursement times: https://www.appliedclinicaltrialsonline.com/technology-helps-trim-reimbursement-times
