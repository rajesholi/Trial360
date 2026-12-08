# CLAUDE.md: ISF module

> This file covers only the **ISF module**. The project's root `CLAUDE.md` describes the overall system, its tech stack and its conventions, and **takes precedence** for anything not specific to ISF. Paths below are relative to this `isf/` folder.

## What this module is

The **Investigator Site File (ISF) module** of the larger system. Clinical research sites use it to create, file, review and archive the essential records of each clinical trial they run. Its structure follows the **CDISC ISF Reference Model (ISF RM) v1.0 (Provisional)**, and it must support inspection readiness under ICH GCP E6(R3).

**Status: planning. No ISF code has been written yet.** This folder holds the reference material and the design decisions made so far. Before writing ISF code, check the open decisions below with the user.

## Folder map

```
isf/
├── CLAUDE.md                     ← this file
├── SETUP.md                      ← one-time step: the pointer to add to the project's root CLAUDE.md
├── docs/
│   ├── README.md                 ← index of all reference docs, key concepts, known source inconsistencies
│   ├── ISF_File_Storage_Structure.md   ← DESIGN: the ISF folder tree + storage rules (most important design doc)
│   ├── ISF_RM_Excel_Tab3_ISF_Structure_1.0.md   ← THE STANDARD: all 126 rows × 12 columns (authoritative data)
│   ├── ISF_RM_Excel_Tab1_Model_Overview.md
│   ├── ISF_RM_Excel_Tab2_Pivot.md
│   ├── ISF_RM_User_Guide_v1.0.md         ← how the standard works and how sites implement it
│   ├── ISF_Plan_Template.md              ← per-study plan the module should help sites complete
│   ├── ISF_RM_Webinar_Feb2026_Introducing_ISF_v1.md
│   └── ISF_RM_Webinar_Oct2025_What_You_Need_to_Know.md   ← older draft (112 artifacts); history only
└── sources/                      ← original files (Excel + PDFs); the Markdown in docs/ was converted from these
```

**Reading order:** this file → `docs/README.md` → `docs/ISF_File_Storage_Structure.md` → `docs/ISF_RM_User_Guide_v1.0.md` → the others as needed.

**Source of truth:** for zone, section, artifact and subartifact data, use `sources/ISF_Reference_Model_Version_1.0_Provisional.xlsx` (tab "ISF Structure 1.0") or its exact Markdown copy. Never invent or rename artifacts. Blocks marked `[Diagram note]` in the docs describe pictures; they are not CDISC text.

## Domain in one minute

- **ISF** = the complete set of essential records a site keeps for one trial. The sponsor's equivalent is the **TMF**.
- **Hierarchy:** Study → **Zone** (14) → **Section** (71) → **Artifact** (123) → **Subartifact** (400). Records (files) are filed at the subartifact level, with versions.
- **Core** = file it if it exists and applies. **Recommended** = file it if you create or receive it.
- **TMF Artifact Group** (column K) maps each ISF artifact to the sponsor's TMF RM v3.3.1, for exchanging records.
- **ISF Plan** = how the ISF is run for a study (template in `docs/ISF_Plan_Template.md`).
- **ISF Index** = the study-specific list derived from the RM. Each item is Applicable, Not Applicable (needs a rationale and an approver), or Provided by Sponsor.
- **Implementation order** (User Guide §3.3, webinar slide 32): 1) Develop the ISF Plan → 2) Create the ISF Index → 3) Maintain the ISF.

## Capabilities the module needs (from the documents)

1. **Study setup and ISF Index:** generate a study's index from the RM; mark items Applicable / Not Applicable (rationale + approver) / Provided by Sponsor; reassess at milestones such as protocol amendments.
2. **Filing:** upload records to subartifacts, with metadata and version history (original, revision 1, revision 2…). Support the zone decision tree (User Guide §3.2) and a naming convention (User Guide §3.1).
3. **ISF Plan:** the Plan Template as a structured form per study, with approvals and version history.
4. **Roles and access:** PI, ISF owner/lead coordinator, site staff, sponsor/CRO monitor (read-only), auditor/inspector, and archivist. Access is granted only after training (Plan §6) and reviewed periodically (Plan §7.2).
5. **Reviews and quality:** QC1/QC2, periodic health reviews, and completeness checks against the index. KPIs for completeness, timeliness (e.g. filed within 5 business days) and quality (Plan §9).
6. **Compliance foundation:** audit trail, e-signatures (21 CFR Part 11 / EU Annex 11 are cited by the documents), certified copies, restricted access to participant personal data, and restricted storage for unblinded records (Plan §8.2–8.4).
7. **Close-out and archive:** close-out checklist, final index, transfer/export with file counts and checksums, retention periods, a legal hold that blocks destruction, and documented destruction (Plan §10–11).
8. **Sponsor exchange:** export records mapped to the sponsor's TMF structure through column K.

## Design decisions made so far

These are explained in `docs/ISF_File_Storage_Structure.md`.

1. **The folder tree is a logical view, not physical folders.** Each file is stored once, under an ID, and never overwritten. A new version is a new file. Position, version, who filed it, when, and status are stored as data.
2. **Core/Recommended and the TMF mapping are stored per subartifact,** not per artifact. Three artifacts mix both (`ISF_01.05.12`, `ISF_01.05.16`, `ISF_02.06.01`).
3. **Subartifacts get system-assigned stable IDs** (suggested `ISF_05.02.01-03`), because the RM gives them none.
4. **Trim whitespace** when importing the Excel (trailing spaces exist, e.g. `"Core "`).
5. **One ISF tree per study per site.** The suggested root is `STUDY_{Protocol}_SITE_{Site}`; this is a suggestion, not a CDISC rule.

## Open decisions (check with the user; do not assume)

1. **Integration with the main system:** which existing parts the ISF module reuses: users and authentication, roles, studies and sites, file storage, audit logging, e-signatures, notifications. Reuse what exists instead of building parallel versions.
2. **Strictness of version 1:** an internal working tool, or validated and ready for audit or inspection from day one (formal Part 11 validation)?
3. **Media:** electronic files only, or also tracking the location of paper originals (hybrid)?
4. **Scope of version 1:** which of the 8 capabilities come first.
5. **Timeline:** is there a deadline or a first study it must support?

## Planned next documents (not written yet)

- Seed data file: all 400 subartifacts as JSON/CSV with IDs, for loading into the database.
- Roles and permissions matrix (mapped onto the main system's roles).
- Workflows and statuses for records, index items and studies.
- Data model (ISF tables and how they link to the main system's tables).
- Compliance requirements checklist (verify the current rules of ICH E6(R3), 21 CFR Part 11 and EU Annex 11 before writing it).

## Working rules

- Follow the tech stack, code layout and conventions in the root `CLAUDE.md`. This module adds no stack choices of its own.
- Treat the RM data as fixed reference data that is loaded and versioned (v1.0 Provisional now; ISF RM v2 is expected with TMF Standard Model v1 in early 2027). Do not hard-code it into logic.
- Don't add regulatory claims that the documents don't support. When regulations matter, say so and check them.
- Known inconsistencies in the source documents are listed in `docs/README.md`. Follow the Excel when they conflict.
