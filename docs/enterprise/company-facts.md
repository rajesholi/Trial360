# Company facts sheet (fill once, used for every client)

Every due-diligence questionnaire asks the same company and commercial questions. Fill the **Answer** column once;
Claude then writes the answers into `docs/trust/question-bank.csv` (the bank IDs are listed) and every client
response picks them up. Items marked ★ are knockouts in at least one buyer's assessment: without them a buyer can
reject us outright.

Status on 2026-11-04: nothing filled. Recommendations are Claude's; change any you disagree with.

## 1. Company

| # | Fact | Bank IDs | Recommendation | Answer |
|---|---|---|---|---|
| 1 ★ | Legal entity name, type, registration number, registered address, date founded | DD-001 | Attach the registry extract (certificate of formation or good standing, under 3 months old) | |
| 2 ★ | Ownership: owners and percentages; parent company if any | DD-001 | A one-line table is enough; buyers want to know who controls the company | |
| 3 | Funding raised and how long current funds last | DD-002 | If bootstrapped, say so and state months of runway; buyers mainly test "will you still exist in 3 years" | |
| 4 | Headcount by function; people dedicated to TMF360 | DD-003 | List contractors and advisers separately and honestly | |
| 5 | Key-person plan: who maintains the platform if the founder is unavailable | DD-004 | Name a backup engineer or firm under contract; point to escrow (row 13) and to the design, tests and validation kept with the code | |
| 6 | Validation partner (independent QA reviewer / CSV consultant) | DD-019 | Appoint one before the first pilot; needed to sign the validation plan and SOPs as independent QA | |

## 2. Security and certification

| # | Fact | Bank IDs | Recommendation | Answer |
|---|---|---|---|---|
| 7 ★ | SOC 2: tool, auditor, Type I date, Type II date | DD-073 | Start a compliance platform (Vanta or Drata) now; Type I in about 3 months, Type II after a 3–6 month observation window. Until then: hosting providers' SOC 2 Type II reports + our controls evidence + a dated plan | |
| 8 | Penetration test: firm, date, scope, retest date | DD-074 | Independent test of app, API and inspection portal before the first client goes live; then yearly. Get two quotes | |
| 9 | Insurance: technology E&O and cyber, insurer, limits | DD-113 | Ask a broker; check each buyer's minimum limits in their contract template | |

## 3. Data and hosting

| # | Fact | Bank IDs | Recommendation | Answer |
|---|---|---|---|---|
| 10 | EU hosting: offered? from when? at what cost? | DD-080 | Offer "dedicated EU deployment on request, 8 weeks, priced separately"; do not promise per-study residency | |
| 11 | HIPAA BAA: will we sign? Supabase BAA in place? | DD-084 | Only if a client stores US PHI; TMF content normally has none. Confirm Supabase's BAA availability on our plan first | |
| 12 | DPA with subprocessor list | DD-085 | Counsel drafts one standard DPA; subprocessors from `vendor-risk-assessment.md` | |
| 13 ★ | Escrow agent, deposit frequency, release triggers | DD-093 | Software escrow agent with quarterly deposits of code + database schema; triggers: insolvency, ceasing trading, unremedied material support failure. Deposit procedure: Day 11 | |
| 14 | On termination: export, then what happens to the data? | DD-087, DD-107 | Full transfer package within 10 business days free (as in the pilot template); after confirmed receipt, the client chooses read-only retention for an agreed period or removal by an operator procedure with a certificate. The removal procedure must be written (the product itself never purges) | |

## 4. Commercial

| # | Fact | Bank IDs | Recommendation | Answer |
|---|---|---|---|---|
| 15 ★ | Licence model and prices | DD-115 | Per study per year, by study size band, plus a one-off implementation fee; users not counted (buyers dislike per-seat for CRO/site users) | |
| 16 | Implementation, validation and migration fees | DD-115 | Fixed price per item, quoted with the pilot | |
| 17 | AI costs | DD-072 | Included up to a fair-use limit per study (the product already enforces a monthly limit per organisation) | |
| 18 | Renewal price cap | DD-114 | Cap at 5 % or CPI per year, whichever is lower (some buyers require ≤ 5 %) | |
| 19 | Price validity | DD-115 | 90 days | |
| 20 | Five-year total cost of ownership | DD-116 | A worked example for a typical study once rows 15–17 are set (Claude can build the table) | |
| 21 | Hypercare after go-live | DD-098 | Weeks 9–13 of the onboarding plan: weekly review call, priority support | |
| 22 | Transition assistance at exit | DD-105 | Transfer package free; hands-on help at a published day rate | |
| 23 | SME support during inspections | DD-108 | Included up to a set number of hours per inspection (suggest 16), then day rate | |

## 5. Quality agreement and contract

| # | Fact | Bank IDs | Recommendation | Answer |
|---|---|---|---|---|
| 24 | Will we sign the client's Quality Agreement / offer ours? | DD-112 | Offer ours with the validation responsibility matrix attached; accept theirs after counsel review | |
| 25 | Client audit rights | DD-110 | One remote or on-site audit per year included, more at cost; for-cause audits always allowed | |
| 26 | Notify clients of our audits/inspections | DD-111 | Yes, within 5 business days, sharing relevant correspondence | |
| 27 | Liability cap, indemnity | DD-113 | Counsel: cap at 12 months' fees, no compliance warranty beyond the validated functions | |
| 28 | MSA terms: confidentiality, termination, IP of co-developed features | DD-120 | Already drafted in the bank; counsel to confirm | |

## 6. Track record (not available yet; be honest)

| Fact | Bank IDs | Position now |
|---|---|---|
| Reference customers ★ | DD-118 | None yet. Offer adviser calls and make the first pilot client a reference (ask for it in the pilot agreement) |
| Production customers, studies, documents | DD-006, DD-007 | None yet |
| Regulatory inspections with the system | DD-109 | None yet; the mock inspection in each pilot is the evidence |
| Device-trial experience | DD-066 | None yet as a vendor; device artifact pack and ISO 14155 alignment exist |
| Case studies | DD-119 | Write one after the first pilot |

## How to use

1. Fill the Answer column (short answers are fine).
2. Tell Claude "facts sheet filled". Claude updates the bank answers and statuses, runs `scripts/trust-check.mjs`,
   regenerates every client response and the trust pack.
