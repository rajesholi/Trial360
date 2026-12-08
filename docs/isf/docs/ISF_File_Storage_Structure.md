<!-- Generated from ISF_Reference_Model_Version_1.0_Provisional.xlsx, tab "ISF Structure 1.0" (126 rows).
Names and numbers are copied exactly from the Excel. Only the layout is new. -->

# ISF File Storage Structure

This is the folder hierarchy of an Investigator Site File (ISF), following the CDISC ISF Reference Model v1.0 (Provisional). The system creates one tree per **study per site**.

## 1. Hierarchy

| Level | Count | ID format | Example | Source column |
|---|---:|---|---|---|
| Study (root) | 1 per study per site | `STUDY_{ProtocolNumber}_SITE_{SiteNumber}` | `STUDY_ABC-123_SITE_001` | (not in RM; set by the system) |
| Zone | 14 | `ISF_NN` | `ISF_05_IRB or IEC` | A (B + C) |
| Section | 71 | `ISF_NN.NN` | `ISF_05.02_IRB or IEC Decisions` | D (E + F) |
| Artifact | 123 | `ISF_NN.NN.NN` | `ISF_05.02.01_IRB or IEC Decision` | G (H + I) |
| Subartifact | 400 | (no ID in the RM) | `Ethics Approval` | J (one per line in the cell) |

- Folder names use the RM "Combined #/Name" format: `{number}_{name}`.
- **Records (files) are filed at the subartifact level.** Each subartifact can hold many records and many versions over time.
- `(C)` = **Core**: file it if it exists and applies. `(R)` = **Recommended**: file it if you create or receive it. (Source: column L.)
- `[TMF: …]` = the matching sponsor TMF RM v3.3.1 artifact (column K), used for exporting records to the sponsor's TMF. `n/a` means there is no TMF equivalent.

## 2. Rules for implementation

1. **Core/Recommended and the TMF mapping belong to the subartifact, not the artifact.** Three artifacts mix Core and Recommended subartifacts:
   - `ISF_01.05.12` Site Policies or Procedures: "Site Operational Procedures TOC" is Core; "Site Operating Procedure", "Site SOP" and "Site Policy" are Recommended.
   - `ISF_01.05.16` Sample Case Report Form: "CRF Summary of Pages" and "Sample Case Report Form" are Core and map to TMF `02.01.07`. "SAE Form Template" and "Other Form Template" are Recommended and have TMF `n/a`.
   - `ISF_02.06.01` Clinical Study Report: the report variants are Core; "Clinical Study Report Investigator Signature Page" is Recommended.
2. **Trim whitespace** when loading the Excel. Some zone, section and artifact names, and two Inclusion values (`"Core "`), have trailing spaces.
3. **Subartifacts have no IDs in the RM.** Give each one a stable ID derived from its artifact, e.g. `ISF_05.02.01-03` (the order within the artifact). Don't use the name as a key.
4. **The tree is a logical view, not physical folders.** Store each file once, under an ID, and never overwrite it. A new version is a new file. Each file's position (zone, section, artifact, subartifact), its version, who filed it, when, and its status are stored as data. That supports the audit trail, moving misfiled records without touching the file, Not Applicable greying, and exporting in the TMF structure (by column K) or as a plain folder tree.
5. **The tree is filtered by the study's ISF Index.** Each artifact (or subartifact) is marked Applicable, Not Applicable or Provided by Sponsor. Not Applicable needs a rationale and an approver (see the User Guide 3.3 and Plan Template 8.1). Not Applicable items stay visible but greyed out.
6. **Suggested record file naming** (from User Guide 3.1): `StudyID_SiteID_Zone_Artifact_Subartifact_Version_Date`, e.g. `ABC-123_001_ISF_05_ISF_05.02.01_EthicsApproval_v2_2026-03-14.pdf`. Sites can customize this in their ISF Plan.

## 3. Size by zone

Core subartifacts: 284 of 400. Recommended: 116.

| Zone | Sections | Artifacts | Subartifacts |
|---|---:|---:|---:|
| ISF_01_Planning and Procedures | 6 | 21 | 50 |
| ISF_02_Study Library | 6 | 11 | 31 |
| ISF_03_Participant Materials | 4 | 7 | 44 |
| ISF_04_Regulatory Submissions | 3 | 3 | 10 |
| ISF_05_IRB or IEC | 5 | 7 | 25 |
| ISF_06_Other Committees | 3 | 3 | 7 |
| ISF_07_Site Documentation | 7 | 21 | 61 |
| ISF_08_IP or Device Documentation | 10 | 16 | 56 |
| ISF_09_Trial Supply Documentation | 3 | 4 | 12 |
| ISF_10_Testing Facility Documentation | 8 | 10 | 35 |
| ISF_11_Monitoring Logs and Reports | 6 | 6 | 25 |
| ISF_12_Safety Events, Logs, and Reports | 4 | 6 | 15 |
| ISF_13_Study and/or Participant Data and Logs | 4 | 6 | 27 |
| ISF_14_Correspondence and Notes to File | 2 | 2 | 2 |
| **Total** | **71** | **123** | **400** |

## 4. Full tree

```text
STUDY_{ProtocolNumber}_SITE_{SiteNumber}/
├── ISF_01_Planning and Procedures/
│   ├── ISF_01.01_ISF Plan/
│   │   └── ISF_01.01.01_ISF/eISF Index/    [TMF: n/a]
│   │       ├── ISF/eISF Index  (R)
│   │       ├── ISF Plan  (R)
│   │       └── ISF Table of Contents  (R)
│   ├── ISF_01.02_Feasibility/
│   │   └── ISF_01.02.01_Feasibility Documentation/    [TMF: 05.01.03 Feasibility Documentation]
│   │       ├── Technical Capabilities Questionnaire  (R)
│   │       ├── Feasibility Documentation  (R)
│   │       └── Site Selection Document  (R)
│   ├── ISF_01.03_Site Selection and Activation/
│   │   └── ISF_01.03.01_Site Activation Document/    [TMF: 05.02.17 IP Site Release Documentation]
│   │       ├── Site Activation Document  (C)
│   │       └── Site Green Light Document  (C)
│   ├── ISF_01.04_Recruitment/
│   │   └── ISF_01.04.01_Recruitment Plan/    [TMF: 01.01.06 Recruitment Plan]
│   │       ├── Recruiting Plan  (R)
│   │       └── Recruiting Progress  (R)
│   ├── ISF_01.05_Guidance Documentation/
│   │   ├── ISF_01.05.01_Informed Consent Plan/    [TMF: n/a]
│   │   │   └── Informed Consent Plan  (R)
│   │   ├── ISF_01.05.02_IP or Device Instructions for Handling/    [TMF: 06.01.02 IP Instructions for Handling]
│   │   │   ├── IP Manual  (C)
│   │   │   ├── IP Directions for Use  (C)
│   │   │   ├── Device User Manual  (C)
│   │   │   ├── Pharmacy Manual  (C)
│   │   │   ├── IP Instructions for Handling  (C)
│   │   │   └── Supply Chain Pathway Plan  (C)
│   │   ├── ISF_01.05.03_IP or Device Labeling Plan/    [TMF: 06.01.07 IP Re labeling Documentation]
│   │   │   └── IP or Device Labeling Plan  (C)
│   │   ├── ISF_01.05.04_IP or Device Transfer Documentation/    [TMF: 06.01.06 IP Transfer Documentation]
│   │   │   ├── IP or Device Documentation  (C)
│   │   │   └── IP or Device Transfer Plan  (C)
│   │   ├── ISF_01.05.05_IP or Device Recall Plan/    [TMF: 06.01.08 IP Recall Documentation]
│   │   │   └── IP or Device Recall Plan  (C)
│   │   ├── ISF_01.05.06_Unblinding Plan/    [TMF: 06.03.02 IP Unblinding Plan]
│   │   │   └── Unblinding Plan  (C)
│   │   ├── ISF_01.05.07_IRT User Manual/    [TMF: 06.06.04 IRT User Manual]
│   │   │   ├── IRT Manual  (C)
│   │   │   └── IRT Quick Reference Guide  (C)
│   │   ├── ISF_01.05.08_Trial Supply Plan/    [TMF: 06.05.01 Non-IP Supply Plan]
│   │   │   ├── Non-IP Supply Plan  (R)
│   │   │   └── Trial Supply Plan  (R)
│   │   ├── ISF_01.05.09_Operational Procedure Manual/    [TMF: 01.01.05 Operational Procedure Manual]
│   │   │   ├── Operating Manual  (R)
│   │   │   └── Quick Reference Guide  (R)
│   │   ├── ISF_01.05.10_Other Plan/    [TMF: n/a]
│   │   │   └── Other Plan  (R)
│   │   ├── ISF_01.05.11_Safety Manual/    [TMF: n/a]
│   │   │   ├── DSM Plan  (R)
│   │   │   ├── Safety Manual  (R)
│   │   │   └── Reportable New Information (RNI) Criteria  (R)
│   │   ├── ISF_01.05.12_Site Policies or Procedures/    [TMF: n/a]
│   │   │   ├── Site Operational Procedures TOC  (C)
│   │   │   ├── Site Operating Procedure  (R)
│   │   │   ├── Site SOP  (R)
│   │   │   └── Site Policy  (R)
│   │   ├── ISF_01.05.13_Manual/    [TMF: 08.01.05 Manual]
│   │   │   ├── Imaging Manual  (R)
│   │   │   ├── Laboratory Manual  (R)
│   │   │   ├── Manual  (R)
│   │   │   ├── Other Manual  (R)
│   │   │   └── Testing Manual  (R)
│   │   ├── ISF_01.05.14_Source Data Agreement/    [TMF: 05.04.02 Source Data Verification]
│   │   │   └── Source Data Agreement  (R)
│   │   ├── ISF_01.05.15_Data Entry Guideline/    [TMF: 10.02.01 CRF Completion Requirements]
│   │   │   ├── Data Entry Guideline  (C)
│   │   │   └── CRF Completion Reference  (C)
│   │   └── ISF_01.05.16_Sample Case Report Form/    [TMF: varies by subartifact]
│   │       ├── CRF Summary of Pages  (C)  [TMF: 02.01.07 Sample Case Report Form]
│   │       ├── Sample Case Report Form  (C)  [TMF: 02.01.07 Sample Case Report Form]
│   │       ├── SAE Form Template  (R)  [TMF: n/a]
│   │       └── Other Form Template  (R)  [TMF: n/a]
│   └── ISF_01.06_System Compliance Information/
│       └── ISF_01.06.01_System Compliance Document/    [TMF: 10.04.03 Validation Documentation]
│           ├── System Compliance Document  (R)
│           └── Electronic Signature Authorization Form  (R)
├── ISF_02_Study Library/
│   ├── ISF_02.01_Recruitment Materials/
│   │   └── ISF_02.01.01_Template Recruitment Document/    [TMF: 02.02.06 Advertisements for Subject Recruitment]
│   │       ├── Advertisements for Participant Recruitment  (R)
│   │       ├── Other Recruitment Material  (R)
│   │       └── Recruitment Document  (R)
│   ├── ISF_02.02_Trial Team Details/
│   │   └── ISF_02.02.01_Trial Team Details/    [TMF: 01.02.01 Trial Team Details]
│   │       ├── Sponsor/CRO Contact Details  (C)
│   │       └── Trial Team Details  (C)
│   ├── ISF_02.03_Product or Device Materials/
│   │   ├── ISF_02.03.01_Investigator's Brochure/    [TMF: 02.01.01 Investigator's Brochure]
│   │   │   ├── Investigational Medicinal Product Documentation  (C)
│   │   │   ├── Investigator's Brochure  (C)
│   │   │   ├── Investigator's Brochure Addendum  (C)
│   │   │   ├── Investigator's Brochure Extension  (C)
│   │   │   ├── Investigator's Brochure Summary of Changes  (C)
│   │   │   └── Report of Prior Investigations  (C)
│   │   └── ISF_02.03.02_Marketed Product Material/    [TMF: 02.01.11 Marketed Product Material]
│   │       ├── Marketed Product Material  (C)
│   │       ├── Package Insert  (C)
│   │       └── Summary of Product Characteristics  (C)
│   ├── ISF_02.04_Protocol and Amendments/
│   │   ├── ISF_02.04.01_Protocol/    [TMF: 02.01.02 Protocol]
│   │   │   └── Protocol  (C)
│   │   ├── ISF_02.04.02_Protocol Amendment/    [TMF: 02.01.04 Protocol Amendment]
│   │   │   ├── Protocol Amendment  (C)
│   │   │   └── Protocol Summary of Changes  (C)
│   │   ├── ISF_02.04.03_Protocol Clarification/    [TMF: 02.01.04 Protocol Amendment]
│   │   │   └── Protocol Clarification  (R)
│   │   └── ISF_02.04.04_Protocol Synopsis/    [TMF: 02.01.03 Protocol Synopsis]
│   │       └── Protocol Synopsis  (C)
│   ├── ISF_02.05_SIV, KOM, or Other Meeting Materials/
│   │   ├── ISF_02.05.01_Investigators Meeting Material/    [TMF: 01.04.03 Investigators Meeting Material]
│   │   │   ├── Investigators Meeting Material  (C)
│   │   │   ├── SIV or KOM Materials  (C)
│   │   │   ├── Training Materials  (C)
│   │   │   ├── Training Agenda  (C)
│   │   │   ├── Training Attendance Sheet  (C)
│   │   │   └── Training Minutes  (C)
│   │   └── ISF_02.05.02_Other Meeting Material/    [TMF: 01.04.03 Investigators Meeting Material]
│   │       └── Other Meeting Material  (C)
│   └── ISF_02.06_Study Reports/
│       └── ISF_02.06.01_Clinical Study Report/    [TMF: 02.03.01 Clinical Study Report]
│           ├── Clinical Investigation Report  (C)
│           ├── Clinical Study Report  (C)
│           ├── Clinical Study Report Synopsis  (C)
│           ├── Study Report  (C)
│           └── Clinical Study Report Investigator Signature Page  (R)
├── ISF_03_Participant Materials/
│   ├── ISF_03.01_Participant Logs/
│   │   ├── ISF_03.01.01_Participant Identification Log/    [TMF: 05.04.10 Subject Identification Log]
│   │   │   ├── Participation Identification Log  (C)
│   │   │   └── Subject Identification Log  (C)
│   │   └── ISF_03.01.02_Participant Log/    [TMF: 05.04.01 Subject Log]
│   │       ├── Informed Consent Log  (C)
│   │       ├── Other Participant Log  (C)
│   │       ├── Participant Eligibility Document  (C)
│   │       ├── Participant Eligibility Log  (C)
│   │       ├── Participant Log  (C)
│   │       ├── Participant Pre-Screening Log  (C)
│   │       ├── Participant Screening Log  (C)
│   │       ├── Participant Visit Log  (C)
│   │       └── Subject Log  (C)
│   ├── ISF_03.02_Participant Consent/
│   │   ├── ISF_03.02.01_Signed ICF/    [TMF: 05.04.11 Source Data]
│   │   │   ├── Child Assent Form  (C)
│   │   │   ├── Consent to Release Information  (C)
│   │   │   ├── ICF  Addendum  (C)
│   │   │   ├── ICF Summary of Changes  (C)
│   │   │   ├── Informed Consent Form  (C)
│   │   │   ├── Other Consent Form  (C)
│   │   │   ├── Parent Permission Form  (C)
│   │   │   ├── Signed ICF  (C)
│   │   │   ├── Teen Assent Form  (C)
│   │   │   └── Waiver Documentation  (C)
│   │   └── ISF_03.02.02_Source Data/    [TMF: 05.04.11 Source Data]
│   │       ├── Final eConsent Data Extract  (R)
│   │       └── Source Data  (R)
│   ├── ISF_03.03_Blank Forms/
│   │   ├── ISF_03.03.01_Blank ICF/    [TMF: 02.02.03  Informed Consent Form]
│   │   │   ├── Blank ICF  (C)
│   │   │   ├── Child Assent Form  (C)
│   │   │   ├── Consent to Release Information  (C)
│   │   │   ├── ICF  Addendum  (C)
│   │   │   ├── ICF Summary of Changes  (C)
│   │   │   ├── Informed Consent Form  (C)
│   │   │   ├── Other Consent Form  (C)
│   │   │   ├── Parent Permission Form  (C)
│   │   │   ├── Teen Assent Form  (C)
│   │   │   └── Waiver Documentation  (C)
│   │   └── ISF_03.03.02_Participant Reported Outcome Data/    [TMF: 02.02.01 Subject Diary]
│   │       ├── Blank Questionnaire  (C)
│   │       ├── Blank Diary  (C)
│   │       ├── Participant Diary  (C)
│   │       ├── Subject Diary  (C)
│   │       ├── Summary of Changes  (C)
│   │       └── Patient Reported Outcome Data  (C)
│   └── ISF_03.04_Other Participant Materials/
│       └── ISF_03.04.01_Other Information Given to Participants/    [TMF: 02.02.07 Other Information Given to Subjects]
│           ├── Other Information Given to Subjects  (R)
│           ├── Other Information Given to Participants  (R)
│           ├── Other Participant Material  (R)
│           ├── Subject Participation Card  (R)
│           └── Site Specific Recruitment Materials  (R)
├── ISF_04_Regulatory Submissions/
│   ├── ISF_04.01_Regulatory Decisions/
│   │   └── ISF_04.01.01_Regulatory Authority Decision/    [TMF: 03.01.02 Regulatory Authority Decision]
│   │       └── Regulatory Authority Decision  (C)
│   ├── ISF_04.02_Regulatory Submissions/
│   │   └── ISF_04.02.01_Regulatory Submission/    [TMF: 03.01.01 Regulatory Submission]
│   │       ├── Annual Report  (C)
│   │       ├── IND Documentation  (C)
│   │       ├── FDA 1571  (C)
│   │       ├── FDA 3674  (C)
│   │       ├── IDE Application  (C)
│   │       ├── Regulatory Authority Submission  (C)
│   │       ├── Regulatory Authority Response  (C)
│   │       └── Regulatory Submission  (C)
│   └── ISF_04.03_Regulatory Communications/
│       └── ISF_04.03.01_Relevant Communications/    [TMF: 03.04.01 Relevant Communications]
│           └── Relevant Communications  (C)
├── ISF_05_IRB or IEC/
│   ├── ISF_05.01_IRB or IEC Qualifications/
│   │   ├── ISF_05.01.01_IRB or IEC Compliance Document/    [TMF: 04.01.05 IRB or IEC Compliance Documentation]
│   │   │   └── IRB or IEC Compliance Document  (C)
│   │   ├── ISF_05.01.02_IRB or IEC Composition Document/    [TMF: 04.01.03 IRB or IEC Composition]
│   │   │   └── IRB or IEC Composition Document  (C)
│   │   └── ISF_05.01.03_IRB or IEC Non-Voting Status Document/    [TMF: 04.01.04 IRB or IEC Documentation of Non Voting Status]
│   │       └── IRB or IEC Non-Voting Status Document  (C)
│   ├── ISF_05.02_IRB or IEC Decisions/
│   │   └── ISF_05.02.01_IRB or IEC Decision/    [TMF: 04.01.02 IRB or IEC Decision]
│   │       ├── Conditional Approval  (C)
│   │       ├── Ethics Approval  (C)
│   │       ├── Ethics Conditional Approval  (C)
│   │       ├── Ethics Decision  (C)
│   │       ├── Ethics Rejection  (C)
│   │       ├── IRB or IEC Decision  (C)
│   │       ├── List of Content Approved  (C)
│   │       └── Other Decisions  (C)
│   ├── ISF_05.03_IRB or IEC Submissions/
│   │   └── ISF_05.03.01_IRB or IEC Submission/    [TMF: 04.01.01 IRB or IEC Submission]
│   │       ├── Site IRB or IEC Package  (C)
│   │       ├── Evidence of Distribution of Progress Report  (C)
│   │       ├── IRB or IEC Progress Report  (C)
│   │       ├── IRB or IEC Submission  (C)
│   │       ├── Notification to IRB or IEC of Safety Information  (C)
│   │       ├── IRB or IEC Notification of Site Closure  (C)
│   │       └── Other IRB or IEC Document  (C)
│   ├── ISF_05.04_Import or Export Licenses/
│   │   └── ISF_05.04.01_Import or Export Documentation/    [TMF: 03.02.02 Import or Export Documentation]
│   │       ├── Import License  (C)
│   │       ├── Import or Export Documentation  (C)
│   │       ├── Export License  (C)
│   │       ├── Device Material Transfer Agreement  (C)
│   │       ├── Device Material Transfer Application  (C)
│   │       └── Device Material Transfer Justification  (C)
│   └── ISF_05.05_IRB or IEC Communications/
│       └── ISF_05.05.01_Relevant Communications/    [TMF: 04.04.01 Relevant Communications]
│           └── Relevant Communications  (C)
├── ISF_06_Other Committees/
│   ├── ISF_06.01_Other Committee Submissions/
│   │   └── ISF_06.01.01_Other Committee Submission/    [TMF: 04.02.01 Other Submissions]
│   │       └── Other Committee Submission  (R)
│   ├── ISF_06.02_Other Committee Decisions/
│   │   └── ISF_06.02.01_Other Committee Decision/    [TMF: 04.02.02 Other Approvals]
│   │       ├── Other Committee Approval  (R)
│   │       ├── Other Conditional Approval  (R)
│   │       ├── Other Committee Rejection  (R)
│   │       ├── Other Committee Decision  (R)
│   │       └── Other Committee List of Content Approved  (R)
│   └── ISF_06.03_Other Committee Communications/
│       └── ISF_06.03.01_Relevant Communications/    [TMF: None]
│           └── Relevant Communications  (C)
├── ISF_07_Site Documentation/
│   ├── ISF_07.01_Site Contact Details/
│   │   └── ISF_07.01.01_Site Contact Details/    [TMF: 05.01.01 Site Contact Details]
│   │       ├── Clinical Trial Site Information Form  (R)
│   │       └── Site Contact Details  (R)
│   ├── ISF_07.02_Insurance/
│   │   └── ISF_07.02.01_Insurance/    [TMF: 02.01.06 Insurance]
│   │       ├── Evidence of Insurance  (R)
│   │       └── Insurance  (R)
│   ├── ISF_07.03_Investigator Agreements and Acknowledgements/
│   │   ├── ISF_07.03.01_Acceptance of Investigator Brochure/    [TMF: 05.02.01 Acceptance of Investigator Brochure]
│   │   │   ├── Acceptance of Investigator Brochure  (C)
│   │   │   ├── Acknowledgement of IB  (C)
│   │   │   ├── Acknowledgement of Package Insert  (C)
│   │   │   └── Acknowledgement of Summary of Product Characteristics  (C)
│   │   ├── ISF_07.03.02_Clinical Trial Agreement/    [TMF: 05.01.12 Clinical Trial Agreement]
│   │   │   ├── Clinical Trial Agreement  (C)
│   │   │   ├── Investigator Regulatory Agreement  (C)
│   │   │   ├── Qualified Investigator Undertaking Form  (C)
│   │   │   └── Indemnity Agreement  (C)
│   │   ├── ISF_07.03.03_Confidentiality Agreement/    [TMF: 05.01.02 Confidentiality Agreement]
│   │   │   └── Confidentiality Agreement  (C)
│   │   ├── ISF_07.03.04_Debarment Statement/    [TMF: 01.01.11 Debarment Statement]
│   │   │   ├── Certification of Non-Debarment  (R)
│   │   │   └── Debarment Statement  (R)
│   │   ├── ISF_07.03.05_Site Signature Sheet/    [TMF: 05.02.18 Site Signature Sheet]
│   │   │   ├── Delegation of Authority  (C)
│   │   │   ├── Site Signature Sheet  (C)
│   │   │   └── Electronic DOA Log  (C)
│   │   ├── ISF_07.03.06_Financial Disclosure Form/    [TMF: 05.02.10 Financial Disclosure Form]
│   │   │   ├── Financial Disclosure Form  (C)
│   │   │   └── Conflict of Interest (COI)  (C)
│   │   ├── ISF_07.03.07_Form FDA 1572 or Equivalent/    [TMF: 05.02.08 Form FDA 1572]
│   │   │   └── Form FDA 1572 or equivalent  (C)
│   │   ├── ISF_07.03.08_Investigator Agreement (Device)/    [TMF: 05.02.19 Investigators Agreement (Device)]
│   │   │   ├── Investigators Agreement (Device)  (C)
│   │   │   └── Form FDA 3654  (C)
│   │   ├── ISF_07.03.09_Data Privacy Agreement/    [TMF: 05.02.11 Data Privacy Agreement]
│   │   │   └── Data Privacy Agreement  (R)
│   │   ├── ISF_07.03.10_Data Sharing Agreement/    [TMF: n/a]
│   │   │   ├── Data Management Plan  (R)
│   │   │   └── Data Sharing Plan  (R)
│   │   ├── ISF_07.03.11_Protocol Amendment Signature Page/    [TMF: 05.02.03 Protocol Amendment Signature Page]
│   │   │   └── Protocol Amendment Signature Page  (C)
│   │   └── ISF_07.03.12_Protocol Signature Page/    [TMF: 05.02.02 Protocol Signature Page]
│   │       └── Protocol Signature Page  (C)
│   ├── ISF_07.04_Other Site Agreements and Financial Documents/
│   │   ├── ISF_07.04.01_Other Financial Agreement/    [TMF: 05.02.14 Other Financial Agreements]
│   │   │   ├── Laboratory Agreement  (R)
│   │   │   ├── Other Agreement  (R)
│   │   │   └── Pharmacy Agreement  (R)
│   │   └── ISF_07.04.02_Other Financial Document/    [TMF: n/a]
│   │       ├── Budget  (R)
│   │       ├── Billing Grid  (R)
│   │       ├── Invoice  (R)
│   │       ├── Other Financial Document  (R)
│   │       ├── Payment  (R)
│   │       └── Receipt  (R)
│   ├── ISF_07.05_Site CVs and Affiliations/
│   │   ├── ISF_07.05.01_Principal Investigator Curriculum Vitae/    [TMF: 05.02.04 Principal Investigator Curriculum Vitae]
│   │   │   ├── Principal Investigator CV  (C)
│   │   │   ├── Principal Investigator Affiliation Form  (C)
│   │   │   └── Principal Investigator Biographical Sketch  (C)
│   │   ├── ISF_07.05.02_Sub-Investigator Curriculum Vitae/    [TMF: 05.02.05 Sub Investigator Curriculum Vitae]
│   │   │   ├── Sub-Investigator CV  (C)
│   │   │   ├── Sub-Investigator Affiliation Form  (C)
│   │   │   └── Sub-Investigator Biographical Sketch  (C)
│   │   └── ISF_07.05.03_Other Curriculum Vitae/    [TMF: 05.02.06 Other Curriculum Vitae]
│   │       ├── Other CV  (C)
│   │       ├── Other Affiliation Form  (C)
│   │       └── Other Biographical Sketch  (C)
│   ├── ISF_07.06_Site Licenses and Certifications/
│   │   └── ISF_07.06.01_Site Staff Qualification Supporting Information/    [TMF: 05.02.07 Site Staff Qualification Supporting Information]
│   │       ├── DEA License  (C)
│   │       ├── Evidence of Registration  (C)
│   │       ├── Medical License  (C)
│   │       ├── Professional License  (C)
│   │       ├── IATA Certification  (C)
│   │       ├── Other Accreditation  (C)
│   │       ├── Other Certification  (C)
│   │       └── Site Staff Qualification Supporting Information  (C)
│   └── ISF_07.07_Site Training Evidence/
│       └── ISF_07.07.01_Site Evidence of Training/    [TMF: 05.02.03 Site Evidence of Training]
│           ├── Bloodborne Pathogen Evidence of Training  (C)
│           ├── HIPAA Evidence of Training  (C)
│           ├── Human Subjects Research Training (HSRP) Evidence of Training  (C)
│           ├── ICH-GCP Evidence of Training  (C)
│           ├── Site Evidence of Training  (C)
│           ├── Site Training Attendance Sheet  (C)
│           └── Site Training Certificate  (C)
├── ISF_08_IP or Device Documentation/
│   ├── ISF_08.01_IP or Device Accountability/
│   │   ├── ISF_08.01.01_IP or Device Accountability Documentation/    [TMF: 06.01.05 IP Accountability Documentation]
│   │   │   ├── IP or Device Accountability Document  (C)
│   │   │   ├── IP or Device Return Document  (C)
│   │   │   ├── IP or Device Transfer Document  (C)
│   │   │   └── Notification of IP or Device Transfer  (C)
│   │   └── ISF_08.01.02_IP or Device Certificate of Destruction/    [TMF: 06.01.11 IP Certificate of Destruction]
│   │       ├── IP or Device Certificate of Destruction  (C)
│   │       └── IP or Device Destruction Documentation  (C)
│   ├── ISF_08.02_IP or Device Allocations/
│   │   ├── ISF_08.02.01_IP or Device Allocation/    [TMF: 06.03.01 IP Treatment Allocation Documentation]
│   │   │   ├── Device Allocation Document  (C)
│   │   │   ├── IP Treatment Allocation Document  (C)
│   │   │   ├── Kit List  (C)
│   │   │   ├── Randomization Envelopes  (C)
│   │   │   ├── Randomization List  (C)
│   │   │   └── Treatment Decoding Form  (C)
│   │   └── ISF_08.02.02_IP or Device Emergency Decoding Authorization/    [TMF: 06.03.03 IP Treatment Decoding Documentation]
│   │       ├── IP or Device Emergency Decoding Authorization  (C)
│   │       └── IP or Device Treatment Decoding Documentation  (C)
│   ├── ISF_08.03_IP or Device Certifications/
│   │   ├── ISF_08.03.01_IP or Device GMP Certification/    [TMF: 06.02.03 IP Verification Statements]
│   │   │   ├── DEA 223  (R)
│   │   │   ├── GMP Certificate  (R)
│   │   │   ├── GMP Manufacturer's Licensing  (R)
│   │   │   ├── GMP Statement  (R)
│   │   │   ├── IP Verification Statement  (R)
│   │   │   ├── Manufacturing Authorization  (R)
│   │   │   ├── Manufacturer's Certificate of Compliance  (R)
│   │   │   ├── Other Certification  (R)
│   │   │   └── TSE Certificate  (R)
│   │   └── ISF_08.03.02_IP or Device QP (Qualified Person) Certification/    [TMF: 06.02.01 QP (Qualified Person) Certification]
│   │       └── QP Certification  (C)
│   ├── ISF_08.04_IP or Device Labeling Document/
│   │   ├── ISF_08.04.01_IP or Device Re-labeling Documentation/    [TMF: 06.01.07 IP Re labeling Documentation]
│   │   │   ├── IP or Device Evidence of Relabeling  (C)
│   │   │   ├── IP or Device Relabeling Document  (C)
│   │   │   └── Notification of IP or Device Relabeling  (C)
│   │   └── ISF_08.04.02_IP or Device Sample Label/    [TMF: 06.01.03 IP Sample Label]
│   │       ├── IP or Device Master Label  (C)
│   │       └── IP or Device Sample Label  (C)
│   ├── ISF_08.05_IP or Device Maintenance/
│   │   └── ISF_08.05.01_IP or Device Maintenance Logs/    [TMF: 06.04.03 Maintenance Logs]
│   │       ├── IP or Device Calibration Certificate  (C)
│   │       ├── IP or Device Calibration Log  (C)
│   │       ├── IP or Device Maintenance Document  (C)
│   │       └── IP or Device Maintenance Log  (C)
│   ├── ISF_08.06_IP or Device Recalls or Deficiencies/
│   │   ├── ISF_08.06.01_IP or Device Quality Complaint Form/    [TMF: 06.01.09 IP Quality Complaint Form]
│   │   │   ├── Device Deficiency Report  (C)
│   │   │   └── IP Quality Complaint Form  (C)
│   │   └── ISF_08.06.02_IP or Device Recall Documentation/    [TMF: 06.01.08 IP Recall Documentation]
│   │       ├── IP or Device Evidence of Recall  (C)
│   │       ├── IP or Device Recall Document  (C)
│   │       └── Notification of IP or Device Recall  (C)
│   ├── ISF_08.07_IP or Device Shipments/
│   │   └── ISF_08.07.01_IP or Device Shipment Documentation/    [TMF: 06.01.04 IP Shipment Documentation]
│   │       ├── IP or Device Acknowledgement of Receipt  (C)
│   │       ├── IP or Device Approval to Ship  (C)
│   │       ├── IP or Device Invoice  (C)
│   │       ├── IP or Device Shipment Document  (C)
│   │       ├── IP or Device Packaging Order  (C)
│   │       ├── IP or Device Shipment Request Form  (C)
│   │       ├── IP or Device Temperature (TempTale) Monitoring  (C)
│   │       └── Significant Supply Disruption Log  (C)
│   ├── ISF_08.08_IP or Device Stability/
│   │   └── ISF_08.08.01_IP or Device Stability Document/    [TMF: 06.01.12 IP Retest and Expiry Documentation]
│   │       ├── Expiry Extension  (C)
│   │       ├── IP or Device Retest and Expiry Document  (C)
│   │       └── IP or Device Stability Confirmation  (C)
│   ├── ISF_08.09_IP or Device Storage and Excursions/
│   │   ├── ISF_08.09.01_IP or Device Storage Condition Documentation/    [TMF: 06.04.01 IP Storage Condition Documentation]
│   │   │   ├── Controlled IP Storage Document  (C)
│   │   │   ├── IP Storage Condition Document  (C)
│   │   │   └── Temperature Log  (C)
│   │   └── ISF_08.09.02_IP or Device Storage Condition Excursion Documentation/    [TMF: 06.04.02 IP Storage Condition Excursion Documentation]
│   │       ├── IP or Device Approval For Use (following temp excursion)  (C)
│   │       ├── IP or Device Storage Condition Excursion Document  (C)
│   │       └── IP or Device Temperature Excursion Form  (C)
│   └── ISF_08.10_IP or Device Communications/
│       └── ISF_08.10.01_Relevant Communications/    [TMF: 06.07.01 Relevant Communications]
│           └── Relevant Communications  (C)
├── ISF_09_Trial Supply Documentation/
│   ├── ISF_09.01_Trial Supply Requests and Shipments/
│   │   ├── ISF_09.01.01_Trial Supply Shipment Documentation/    [TMF: 06.05.02 Non-IP Shipment Documentation]
│   │   │   ├── Trial Supply Acknowledgement of Receipt  (R)
│   │   │   ├── Trial Supply Approval to Ship  (R)
│   │   │   ├── Trial Supply Packaging Order  (R)
│   │   │   ├── Trial Supply Shipment Request Form  (R)
│   │   │   ├── Trial Supply  Shipment Document  (R)
│   │   │   └── Trial Supply Trial Supply Invoice  (R)
│   │   └── ISF_09.01.02_Trial Supply Return Documentation/    [TMF: 06.05.03 Non-IP Return Documentation]
│   │       ├── Trial Supply Acknowledgement of Return  (R)
│   │       ├── Trial Supply Return Document  (R)
│   │       └── Trial Supply Return Form  (R)
│   ├── ISF_09.02_Trial Supply Storage/
│   │   └── ISF_09.02.01_Trial Supply Storage Documentation/    [TMF: 06.05.04 Non-IP Storage Documentation]
│   │       ├── Trial Supply Storage Document  (R)
│   │       └── Trial Supply Storage Condition Excursion Document  (R)
│   └── ISF_09.03_Trial Supply Communications/
│       └── ISF_09.03.01_Relevant Communications/    [TMF: 06.07.01 Relevant Communications]
│           └── Relevant Communications  (C)
├── ISF_10_Testing Facility Documentation/
│   ├── ISF_10.01_Imports and Exports/
│   │   ├── ISF_10.01.01_Supply Import Documentation/    [TMF: 08.01.06 Supply Import Documentation]
│   │   │   ├── Biologic Supply Import  (R)
│   │   │   ├── Biosafety Statements  (R)
│   │   │   ├── Customs Statements  (R)
│   │   │   ├── Proforma Invoices  (R)
│   │   │   ├── Secure Handling of Material and Data  (R)
│   │   │   ├── Supply Import Documentation  (R)
│   │   │   └── Supply Import Licenses  (R)
│   │   └── ISF_10.01.02_Sample Import or Export Documentation/    [TMF: 08.02.04 Sample Import or Export Documentation]
│   │       ├── Sample Import or Export Documentation  (C)
│   │       ├── Specimen Export Documentation  (C)
│   │       ├── Specimen Import Documentation  (C)
│   │       ├── Sample Log  (C)
│   │       └── Specimen Log  (C)
│   ├── ISF_10.02_Normal Ranges/
│   │   └── ISF_10.02.01_Normal Ranges/    [TMF: 08.01.04 Normal Ranges]
│   │       └── Normal Ranges  (C)
│   ├── ISF_10.03_Qualifications/
│   │   ├── ISF_10.03.01_Facility Certification or Accreditation/    [TMF: 08.01.01 Certification or Accreditation]
│   │   │   ├── CAP Certification  (C)
│   │   │   ├── CLIA Certification  (C)
│   │   │   ├── ISO Certification  (C)
│   │   │   ├── Other Accreditation  (C)
│   │   │   └── Other Certification  (C)
│   │   └── ISF_10.03.02_Head of Facility Curriculum Vitae/    [TMF: 08.01.07 Head of Facility Curriculum Vitae]
│   │       ├── Facility CV  (R)
│   │       ├── Head of Facility Curriculum Vitae  (R)
│   │       └── Other Curriculum Vitae  (R)
│   ├── ISF_10.04_Record of Retained Samples/
│   │   └── ISF_10.04.01_Record of Retained Samples/    [TMF: 08.02.05 Record of Retained Samples]
│   │       ├── Biorepository  (C)
│   │       ├── Destruction Records  (C)
│   │       ├── Dispatch Form  (C)
│   │       ├── Inventory From Lab  (C)
│   │       └── Record of Retained Samples  (C)
│   ├── ISF_10.05_Results/
│   │   └── ISF_10.05.01_Results Documentation/    [TMF: 08.01.03 Laboratory Results Document]
│   │       ├── Biochemical Testing Results  (R)
│   │       ├── Imaging Upload  (R)
│   │       ├── Independent Rater Data  (R)
│   │       ├── Laboratory Results  (R)
│   │       └── Results Documentation  (R)
│   ├── ISF_10.06_Sample Storage Condition/
│   │   └── ISF_10.06.01_Sample Storage Condition Log/    [TMF: 08.02.03 Sample Storage Condition Log]
│   │       ├── Sample Storage Condition Log  (R)
│   │       └── Sample Storage Condition Document  (R)
│   ├── ISF_10.07_Other Testing Facility Documentation/
│   │   └── ISF_10.07.01_Other Testing Facility Document/    [TMF: n/a]
│   │       └── Other Testing Facility Document  (R)
│   └── ISF_10.08_Testing Facility Communications/
│       └── ISF_10.08.01_Relevant Communications/    [TMF: 08.03.01 Relevant Communications]
│           └── Relevant Communications  (C)
├── ISF_11_Monitoring Logs and Reports/
│   ├── ISF_11.01_Monitoring Logs/
│   │   └── ISF_11.01.01_Monitoring Log/    [TMF: 05.04.04 Visit Log]
│   │       ├── External Monitoring Log  (R)
│   │       ├── Internal Monitoring Log  (R)
│   │       └── Monitoring Log  (R)
│   ├── ISF_11.02_Pre Trial Visit/
│   │   └── ISF_11.02.01_Pre Trial Monitoring Report/    [TMF: 05.01.04 Pre Trial Monitoring Report]
│   │       ├── Pre Trial Visit Confirmation Letter  (C)
│   │       ├── Pre Trial Visit Document  (C)
│   │       ├── Pre Trial Visit Follow Up Letter  (C)
│   │       ├── Pre Trial Visit Waiver  (C)
│   │       └── Site Selection Letter  (C)
│   ├── ISF_11.03_Initiation Visit/
│   │   └── ISF_11.03.01_Trial Initiation Monitoring Report/    [TMF: 05.03.01 Trial Initiation Monitoring Report]
│   │       ├── Initiation Visit Document  (C)
│   │       ├── Trial Initiation Monitoring Report  (C)
│   │       ├── Trial Initiation Visit Confirmation Letter  (C)
│   │       ├── Trial Initiation Visit Follow Up Letter  (C)
│   │       └── Trial Initiation Visit Waiver  (C)
│   ├── ISF_11.04_Interim Visits/
│   │   └── ISF_11.04.01_Monitoring Visit Report/    [TMF: 05.04.03 Monitoring Visit Report]
│   │       ├── Internal Visit Monitoring Document  (R)
│   │       ├── Interim Visit Document  (R)
│   │       ├── Interim Monitoring Visit Confirmation Letter  (R)
│   │       └── Interim Monitoring Visit Follow Up Letter  (R)
│   ├── ISF_11.05_Close Out Visit/
│   │   └── ISF_11.05.01_Final Trial Close Out Monitoring Report/    [TMF: 05.04.08 Final Trial Close Out Monitoring Report]
│   │       ├── Close Out Visit Document  (C)
│   │       ├── Close Out Visit Confirmation Letter  (C)
│   │       ├── Close Out Visit Follow Up Letter  (C)
│   │       └── Final Trial Close Out Monitoring Report  (C)
│   └── ISF_11.06_Other Monitoring Activity/
│       └── ISF_11.06.01_Additional Monitoring Activity/    [TMF: 05.04.05 Additional Monitoring Activity]
│           ├── Audit Materials  (R)
│           ├── Other Monitoring Document  (R)
│           ├── Non-Routine Monitoring Visit Confirmation Letter  (R)
│           └── Non-Routine Monitoring Visit Follow Up Letter  (R)
├── ISF_12_Safety Events, Logs, and Reports/
│   ├── ISF_12.01_Safety Events at Site/
│   │   └── ISF_12.01.01_Site Safety Report/    [TMF: n/a]
│   │       ├── AE Report  (C)
│   │       ├── Pregnancy Report  (C)
│   │       ├── Safety Event Log  (C)
│   │       ├── Site Safety Report  (C)
│   │       ├── SPEI Report  (C)
│   │       └── Unanticipated Device Report  (C)
│   ├── ISF_12.02_Sponsor Safety Reports/
│   │   ├── ISF_12.02.01_Expedited Sponsor Safety Report/    [TMF: 07.02.01 Expedited Safety Report]
│   │   │   └── Expedited Sponsor Safety Report  (C)
│   │   ├── ISF_12.02.02_Notification to Investigators of Safety Information/    [TMF: 05.04.09 Notification to Investigators of Safety Information]
│   │   │   ├── Notification to Investigators of Safety Information  (C)
│   │   │   ├── Sponsor Safety Report  (C)
│   │   │   └── Unanticipated Problem Report  (C)
│   │   └── ISF_12.02.03_Pharmacovigilance Database Line Listing/    [TMF: 07.01.02 Pharmacovigilance Database Line Listing]
│   │       ├── Annual Safety Report (ASR)  (C)
│   │       ├── Developmental Safety Update Report (DSUR)  (C)
│   │       └── Sponsor Safety Report Listing  (C)
│   ├── ISF_12.03_Data and Safety Monitoring Reports/
│   │   └── ISF_12.03.01_Data and Safety Monitoring Report/    [TMF: n/a]
│   │       └── Data and Safety Monitoring Report  (R)
│   └── ISF_12.04_Safety Communications/
│       └── ISF_12.04.01_Relevant Communications/    [TMF: 07.03.01 Relevant Communications]
│           └── Relevant Communications  (C)
├── ISF_13_Study and/or Participant Data and Logs/
│   ├── ISF_13.01_Deviations/
│   │   └── ISF_13.01.01_Protocol Deviations/    [TMF: 05.04.06 Protocol Deviations]
│   │       ├── Deviation Document  (C)
│   │       ├── Other Deviation Log  (C)
│   │       ├── Other Deviation Document  (C)
│   │       ├── Other Deviation Report  (C)
│   │       ├── Protocol Deviation Log  (C)
│   │       ├── Protocol Deviation Document  (C)
│   │       └── Protocol Deviation Report  (C)
│   ├── ISF_13.02_System Management and Access Logs/
│   │   └── ISF_13.02.01_System Account Management/    [TMF: 10.04.01 System Account Management]
│   │       ├── System Account Management Log  (C)
│   │       ├── System Account Management  (C)
│   │       └── System Account Management Document  (C)
│   ├── ISF_13.03_Source Data and Device Extracts/
│   │   ├── ISF_13.03.01_Data Clarification Document/    [TMF: 10.02.04 Documentation of Corrections to Entered Data]
│   │   │   ├── Data Clarification Document  (C)
│   │   │   ├── Data Clarification Listing  (C)
│   │   │   ├── Data Clarification Form  (C)
│   │   │   └── Data Query Form  (C)
│   │   ├── ISF_13.03.02_Documentation of Corrections to Entered Data/    [TMF: 10.02.04 Documentation of Corrections to Entered Data]
│   │   │   ├── Data Correction Document  (C)
│   │   │   ├── Documentation of Corrections to Entered Data  (C)
│   │   │   └── Self evident correction documentation  (C)
│   │   └── ISF_13.03.03_Final Participant Data/    [TMF: 10.02.05 Final Subject Data]
│   │       ├── Data Extract  (C)
│   │       ├── Final Participant CRFs  (C)
│   │       ├── Final Participant Data  (C)
│   │       ├── Site Level Device Extract  (C)
│   │       ├── Site Level Source Data Worksheet  (C)
│   │       └── Final Participant CRFs Acknowledgement of Receipt  (C)
│   └── ISF_13.04_Unblinding Documentation/
│       └── ISF_13.04.01_Unblinding Document/    [TMF: 11.02.06 End of Trial or Interim Unblinding]
│           ├── Administrative Interim Unblinding Request Form  (C)
│           ├── End of Trial or Interim Unblinding Document  (C)
│           ├── Results Release Authorization Memorandum  (C)
│           └── Unblinding Document  (C)
└── ISF_14_Correspondence and Notes to File/
    ├── ISF_14.01_Other Relevant Communications/
    │   └── ISF_14.01.01_Relevant Communication/    [TMF: Varied]
    │       └── Relevant Communication  (C)
    └── ISF_14.02_Filenotes/
        └── ISF_14.02.01_Filenote/    [TMF: Varied]
            └── Filenote  (C)
```
