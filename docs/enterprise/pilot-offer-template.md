<!-- Template. Copy to clients/<client>/pilot-offer.md and replace {{…}} and [OWNER: …]. Keep the evidence numbers in section 5 in step with docs/trust/evidence/demo-evidence.md. -->
# TMF360 pilot proposal for {{CLIENT}}

Fixed-price, milestone-based pilot of TMF360 on one {{CLIENT}} study

Prepared for: {{CONTACT}}, {{CLIENT}} · Version 0.1 DRAFT · [OWNER: date sent] · Valid for 90 days from that date

---

## 1. Summary

We propose a 90-day pilot of TMF360 on one {{CLIENT}} study, at a fixed price paid against three milestones.
The study is **live and validated by week 8** ({{CLIENT_REQUIREMENT_REF: e.g. "in line with your requirement 4.3"}}).
Weeks 9–13 are live use and a mock inspection. At day 90 you decide, against measures agreed now, whether to move
to a full contract.

To keep your risk low, the pilot runs **in parallel**. Your current TMF stays the official record until you sign the
user acceptance test and decide in writing to switch. If you stop, you get a complete export of everything at no
cost (section 7).

## 2. Scope

| In scope | Out of scope (can be added by change request) |
|---|---|
| One {{CLIENT}} study (device or drug), all its countries and sites | Further studies (quoted separately) |
| Up to [OWNER: number] named users, including CRO and site users | Integrations with EDC or CTMS |
| Migration of the study's existing TMF: EMS package or files with an index, up to [OWNER: number] documents | Scanning or indexing of paper records |
| Set-up of your file plan on the CDISC TMF Reference Model 3.3.1, with device artifacts where relevant | Writing {{CLIENT}} SOPs (we supply templates) |
| Validation of the pilot release: IQ, OQ, PQ/UAT support, interim validation summary | Hosting outside the United States during the pilot (see section 8) |
| Training for administrators, the TMF team, QA and CRO/site users | |
| Weekly status report; mock inspection in week 11 | |

## 3. Plan and milestones

| Weeks | Phase | What happens | Milestone and payment |
|---|---|---|---|
| 1–2 | Set-up | Organisation, security settings (two-factor sign-in required), users, study, countries and sites, eTMF plan, QC workflow, CRO access | **M1: set-up accepted by your TMF lead: 30 %** |
| 3–5 | Migration | Mapping agreed with you; content loaded in batches; every file re-hashed by the server; exceptions resolved; each batch reconciled and accepted by your TMF lead with an electronic signature | |
| 5–7 | Validation | IQ and OQ for the pilot release; PQ/UAT with your users on your study; timed full export and EMS round trip on your data | |
| 8 | Go-live | Your QA signs the interim validation summary; training records filed | **M2: go-live: 40 %** |
| 9–13 | Live use | Daily filing and QC; weekly TMF Health review; monthly reports; **mock inspection in week 11**; archive package rehearsal; restore-drill evidence | **M3: pilot review against the success measures: 30 %** |

Total fixed price: **[OWNER: price, currency]**, excluding taxes. No usage-based AI charges during the pilot.
[OWNER: confirm AI cost position; DD-072.]

Remedy if we are late: if go-live (M2) slips past week 8 for reasons within our control, the M2 payment is reduced
by [OWNER: % per week, suggest 5 %], up to [OWNER: cap, suggest 20 %].

## 4. Success measures (agreed before start)

| # | Measure | Target | How it is shown |
|---|---|---|---|
| 1 | Migrated documents reconciled by file hash | 100 %; every exception resolved or justified in writing | Signed reconciliation report per batch |
| 2 | Metadata kept in an EMS transfer | 0 records and 0 fields lost | Field-by-field comparison on your data (see our evidence below) |
| 3 | Full export of the study | Complete, byte-identical files, in the Reference Model folder structure, with metadata, audit trail and signatures | Timed export in front of you; checksums verified |
| 4 | Completeness and health figures | Match your manual counts | Side-by-side comparison at go-live |
| 5 | Users complete their tasks | No workarounds needed for filing, QC, search and reports | UAT sign-off; observed sessions; short survey |
| 6 | Mock inspection | All requests answered within the agreed time; no access outside the agreed scope | Inspection activity log export |
| 7 | Availability | 99.5 % per month during weeks 9–13 | Uptime record from our monitoring [OWNER: monitoring live before start] |
| 8 | Open critical deviations | None at day 90 | Validation summary |

## 5. What we have already demonstrated

From our test environment, 3 November 2026: a study of 150 Final documents across all 11 Reference Model zones.

- Full ZIP export in **21 seconds**, every file byte-identical to the original, in zone / section / artifact
  folders, with an Office Open XML metadata sheet.
- Signed transfer package with every version, the audit trail, signatures and a SHA-256 manifest: 0 mismatches.
- EMS v1.0.2 exchange file: 0 errors against the official schema. Loaded into a second organisation and accepted:
  **150 of 150 records, 0 fields lost.**
- Audit trail hash chain verified intact.

We will repeat these steps on your study during the pilot (success measures 2 and 3).

## 6. Roles

| {{CLIENT}} | Trial360 |
|---|---|
| TMF lead: file plan, mapping decisions, batch acceptance | Implementation lead: runs the plan, set-up, migration batches, weekly report |
| QA: approves the validation plan, witnesses PQ/UAT, signs the summary | Validation lead: IQ/OQ, PQ scripts, validation summary |
| Users for training and UAT (about [OWNER: hours] per person) | Training sessions and material |
| CRO contact: supplies the legacy TMF export | Support: Critical issues answered within 4 hours, 24×7 |

## 7. If you decide not to continue

- Within **10 business days** of your request we deliver the full study as a signed transfer package (ZIP in the
  Reference Model structure with metadata, audit trail, signatures and checksums) and as an EMS exchange package.
  No charge.
- You own all trial data. What happens to the copy in TMF360 afterwards (kept read-only for an agreed period, or
  removed on your written instruction) is set in the data processing agreement. [OWNER/counsel: removal procedure.]

## 8. Open points we are transparent about

- **Security certification:** we do not yet hold SOC 2 Type II or ISO 27001. A SOC 2 programme is starting
  [OWNER: tool and date]. We ask you to accept a **conditional pass** for the pilot, based on our hosting
  providers' SOC 2 Type II reports and our controls evidence (access tests, audit-trail integrity, release IQ).
- **References:** {{CLIENT}} would be among our first clients. We offer calls with [OWNER: advisers] instead.
- **Hosting:** production is in the United States (Supabase us-east-1, Vercel iad1). An EU deployment is
  [OWNER: available from date / on request].
- **Package size:** ZIP, archive and transfer packages of a large TMF arrive automatically as several ZIP parts, each
  with its own manifest and SHA-256. An EMS exchange package is one file and must fit our storage upload limit (about
  50 MB until we raise it), so a large EMS handover is sent as several packages by scope. This does not change the
  timeline above.
- **PDF/A renditions** for long-term archive need our converter to be switched on in production. Until then exports
  carry the original files. [OWNER: date.]
- **Validation documents** (plan, protocol, OQ report) are drafts until signed by us and your QA; signing them is
  part of the pilot.

## 9. Next steps

1. Call to agree scope, price and success measures (this document).
2. Pilot agreement, Quality Agreement (with our validation responsibility matrix) and DPA.
3. Kick-off: week 1 starts on [OWNER: date].

[OWNER: name, title, legal entity, contact details]
