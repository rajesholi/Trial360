# Better guides for Trinity

The PDF asks "how do we make a company chatbot cheap and safe?". These guides ask "how do we prove to an inspector that
this AI can be trusted for its purpose?", which is the question Trial360's clients ask.

| # | Guide | Status | How we use it |
|---|---|---|---|
| 1 | **ISPE GAMP Guide: Artificial Intelligence** (July 2025) | Published, paid | Main validation handbook. Add-on to GAMP 5 (which SOP-002 builds on): risk assessment, testing an AI system, supplier duties, operation. The language client QA auditors expect. Buy when budget allows (fits the client-readiness grant). |
| 2 | **FDA–EMA Guiding Principles of Good AI Practice in Drug Development** (January 2026) | Published, free, not binding | Top-level checklist (10 principles, below). Quote in due-diligence answers. Not yet cited in SOP-009. |
| 3 | **FDA draft guidance: Considerations for the Use of AI to Support Regulatory Decision-Making** (January 2025) | Still draft (no final found as of Dec 2026) | 7-step credibility assessment: question, context of use, model risk, plan, execute, document, decide. Template for the Trinity eval write-up. |
| 4 | **EU GMP Annex 22 (Artificial Intelligence)** | Draft being revised after ~1,300 comments; final expected around end 2026 | Watch, don't build to it yet. First draft kept generative AI out of critical uses. Trinity is advisory, so safe either way; inspectors will borrow its words. |
| 5 | **OWASP Top 10 for LLM Applications (2025)** and Anthropic eval docs | Published | Engineering side: injection, output handling, test sets. `docs/trust/owasp-self-assessment.md` already covers part. |

Already cited in SOP-009 §6: EU GMP Annex 11 §4, draft Annex 22, FDA draft AI guidance (2025).

## FDA–EMA 10 principles (January 2026)
1. Human-centric by design
2. Risk-based approach (proportionate validation, mitigation and oversight based on context of use and model risk)
3. Adherence to standards (legal, ethical, technical, scientific, cybersecurity, regulatory, incl. GxP)
4. Clear context of use (role and scope)
5. Multidisciplinary expertise (AI and the context of use) across the life cycle
6. Data governance and documentation (traceable, verifiable provenance; privacy)
7. Model design and development practices (fit-for-use data, interpretability, robustness)
8. Risk-based performance assessment (the complete system incl. human-AI interaction)
9. Life cycle management (scheduled monitoring, periodic re-evaluation, drift)
10. Clear, essential information (plain language on context of use, performance, limits, updates)

## Sources
- ISPE GAMP Guide: Artificial Intelligence: https://ispe.org/publications/guidance-documents/gamp-guide-artificial-intelligence
- FDA–EMA principles (PDF): https://www.ema.europa.eu/en/documents/other/guiding-principles-good-ai-practice-drug-development_en.pdf
- FDA draft AI guidance: https://www.fda.gov/regulatory-information/search-fda-guidance-documents/considerations-use-artificial-intelligence-support-regulatory-decision-making-drug-and-biological
- Annex 22 status (PharmTech): https://www.pharmtech.com/view/ai-pulse-check-annex-22-favors-static-models
- EMA/HMA AI stakeholder notes, Feb 2026: https://www.ema.europa.eu/en/documents/minutes/summary-notes-meeting-hma-ema-group-focused-ai-industry-stakeholders-february-2026_en.pdf
- PwC on Annex 22: https://www.pwc.be/en/news-publications/2026/annex-22-making-ai-work-in-a-good-practice-gxp-environment.html
