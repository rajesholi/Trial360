# ISF Reference Model: Reference Documents

This folder holds Markdown conversions of the CDISC **Investigator Site File Reference Model (ISF RM)** materials. The ISF is the organized set of essential records a clinical-trial site keeps to show how a trial was run. The ISF RM is CDISC's standard structure for it, aligned with the sponsor-side TMF Reference Model v3.3.1.

All text was converted from the originals without rewording. Comments at the top of each file say exactly what was changed (headers/footers removed, formula values shown, and so on). Blocks labelled **[Diagram note]** describe pictures and are *not* original text.

## What we're building

An ISF (Investigator Site File) management system for clinical research sites. This is the ISF module of a larger system. See `../CLAUDE.md` (in this `isf/` folder) for the module goal, the decisions made so far, and the open questions. The original Excel and PDF files are in `../sources/`.

## Files: what each one is and when to use it

| File | Source | Use it for |
|---|---|---|
| `ISF_RM_Excel_Tab3_ISF_Structure_1.0.md` | Excel tab "ISF Structure 1.0" | **The data model itself.** 126 rows (123 unique artifacts; 3 artifacts span two rows) × 12 columns (A–L). It is the authoritative list of zones, sections, artifacts, subartifacts, TMF mappings and Core/Recommended status. |
| `ISF_File_Storage_Structure.md` | Built from the Excel tab | **The ISF folder tree** (Study → Zone → Section → Artifact → Subartifact) with Core/Recommended and TMF mapping on each subartifact, plus storage rules for building the system. |
| `ISF_RM_Excel_Tab1_Model_Overview.md` | Excel tab "Model Overview" | Purpose of the model, how it's organized, and the list of 14 zones. |
| `ISF_RM_Excel_Tab2_Pivot.md` | Excel tab "Pivot" | Count of artifacts per zone (total 126). |
| `ISF_RM_User_Guide_v1.0.md` | ISF RM User Guide v1.0 Final (Oct 2026) | **How the model works and how to implement it.** Defines each of the 12 columns, explains zones → sections → artifacts → subartifacts, the ISF Plan vs ISF Index, a filing decision tree, a glossary, and section-by-section instructions for the Plan Template (Appendix B). |
| `ISF_Plan_Template.md` | ISF Plan Template (Word → PDF) | The fill-in template a site completes for each study (approvals, SOPs, training, access, reviews, close-out, retention). `[ENTER …]` marks fields to fill in. |
| `ISF_RM_Webinar_Feb2026_Introducing_ISF_v1.md` | CDISC webinar, 11 Feb 2026 (38 slides) | Overview and background: goals, benefits, timeline, the 3-step implementation (Plan → Index → Maintain), and where to download the model. |
| `ISF_RM_Webinar_Oct2025_What_You_Need_to_Know.md` | CDISC webinar, 13 Oct 2025 (20 slides) | History: initiative team, timeline, public-review comment statistics. The model it shows is an **earlier draft**. |

## Key concepts

- **Hierarchy:** Zone (14, `ISF_01`–`ISF_14`) → Section (`ISF_01.01`) → Artifact (`ISF_01.01.01`) → Subartifact (the individual records, listed in column J and separated by `<br>`).
- **Combined columns:** columns A, D and G are formulas in Excel that join number + "_" + name (e.g. `ISF_01_Planning and Procedures`).
- **TMF Artifact Group (column K):** maps each ISF artifact to its TMF RM v3.3.1 artifact (e.g. `05.01.03 Feasibility Documentation`). It is `n/a` for 13 artifacts.
- **ISF Inclusion (column L):** *Core* = "file it if it exists and applies" (based on ICH guidelines). *Recommended* = "file it if you create it or receive it."
- **ISF Plan** = how the ISF is run for a study. **ISF Index** = the study-specific list derived from the RM, with each artifact marked Applicable / Not Applicable / Provided by Sponsor.

## Inconsistencies found in the source documents (not caused by the conversion)

1. **Core/Recommended counts:** the Feb 2026 webinar (slide 23) says 126 artifacts = 89 Core + 37 Recommended. The Excel file actually has **86 Core + 40 Recommended**.
2. **Trailing spaces:** two Excel rows have `"Core "` (with a trailing space) in column L: ISF_07.06.01 and ISF_07.07.01. Trim the value when parsing.
3. **Old draft counts:** the Oct 2025 webinar shows a draft pivot with **112** artifacts. The current Excel file has **126**. Use the Excel file.
4. **User Guide cross-reference:** section 3.1 says the ISF plan is in "Appendix C", but the Plan Template instructions are in **Appendix B**. Appendix C is the legal disclaimers.
5. **User Guide headers:** the original PDF's running headers on pages 10–17 say "CDISC Unified Study Definitions Model Implementation Guide (USDM-IG)", which looks like a copy-paste error. They were removed in the conversion.
6. **Duplicate section number:** the User Guide's Appendix B has two sections numbered "Section 11" (Transfer and Archiving; Appendix). In the Plan Template, Appendix is Section 12.
7. **Zone names:** these vary slightly between documents ("Planning & Procedures" vs "Planning and Procedures", "IRB / IEC" vs "IRB or IEC"). The Excel names are canonical.
