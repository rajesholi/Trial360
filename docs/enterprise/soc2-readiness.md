# SOC 2 readiness: controls we have, and the gaps

Internal working document (not in the client trust pack). Maps TMF360's existing controls to the AICPA Trust
Services Criteria (2017, revised points of focus) for **Security** (common criteria CC1–CC9), **Availability** (A1),
**Confidentiality** (C1) and **Processing integrity** (PI1), so a compliance platform (Vanta or Drata) and an auditor
can start from evidence that already exists. Prepared 2026-11-04 from the repository and production configuration.

Status: **Have** = control operates and leaves evidence · **Partial** = control exists but is missing a written
policy, an owner record or periodic evidence · **Gap** = nothing yet.

## Summary

| Area | Have | Partial | Gap | Main gaps |
|---|---:|---:|---:|---|
| CC1 Control environment | 0 | 2 | 3 | Code of conduct, org chart, background checks, security training records |
| CC2 Communication | 2 | 1 | 0 | Written policy set |
| CC3 Risk assessment | 0 | 3 | 1 | Annual risk assessment; fraud risk |
| CC4 Monitoring | 1 | 1 | 0 | Internal control review |
| CC5 Control activities | 1 | 1 | 1 | Approved policies |
| CC6 Logical access | 6 | 1 | 1 | Malware scanning of uploads; quarterly access review record |
| CC7 System operations | 0 | 3 | 2 | Vulnerability management (found 1 critical, 5 high, Fix 10); restore drill |
| CC8 Change management | 0 | 1 | 0 | Second-person review of production changes |
| CC9 Risk mitigation | 0 | 1 | 1 | Business continuity plan, insurance |
| A1 Availability | 1 | 1 | 1 | External uptime monitoring; recovery test |
| C1 Confidentiality | 1 | 0 | 1 | Data disposal procedure |
| PI1 Processing integrity | 5 | 0 | 0 | none |

Readiness for a **Type I** audit (design of controls at a date): about 2–3 months of work, mostly policies and
records rather than code. **Type II** then needs 3–6 months of the controls operating with evidence.

## Common criteria

### CC1 Control environment
| Criterion | Status | What exists | What is missing |
|---|---|---|---|
| CC1.1 Integrity and ethical values | Gap | none | Code of conduct, acknowledged yearly |
| CC1.2 Oversight by a board or equivalent | Gap | none | Named oversight (founder plus an adviser) with a yearly security review minute |
| CC1.3 Structure, reporting lines, responsibilities | Partial | Responsibility matrix for validation (`docs/trust/validation-responsibility-matrix.md`) | Org chart; security roles (security officer, QA) named |
| CC1.4 Competence | Gap | none | Job descriptions; background checks for anyone with production access |
| CC1.5 Accountability | Partial | Every action attributable to a person in the audit trail | Security awareness training records (Day 11 builds the course) |

### CC2 Communication and information
| Criterion | Status | What exists | What is missing |
|---|---|---|---|
| CC2.1 Quality information for controls | Have | Hash-chained audit trail; IQ on production at each release; release records with validation impact | |
| CC2.2 Internal communication | Partial | Change control log, SOP outlines | Approved policy set (information security, access, change, incident, vendor, BCP) |
| CC2.3 External communication | Have | Public `/trust` page, `/api/status`, in-product release notices with validation impact, incident procedure (draft) | |

### CC3 Risk assessment
| Criterion | Status | What exists | What is missing |
|---|---|---|---|
| CC3.1 Objectives specified | Partial | Validation plan with intended use and requirements (214 IDs) | Security objectives statement |
| CC3.2 Risks identified and analysed | Partial | Validation risk table; vendor risk assessment (draft) | Yearly information-security risk assessment with a register |
| CC3.3 Fraud risk | Gap | none | Fraud risk considered in the risk assessment |
| CC3.4 Changes that affect controls | Partial | Change control with validation impact per release | Recorded in the yearly risk review |

### CC4 Monitoring activities
| Criterion | Status | What exists | What is missing |
|---|---|---|---|
| CC4.1 Ongoing and separate evaluations | Have | Automated test suites (unit, integration, end-to-end) and authorisation-boundary tests at every release; IQ check on production; trust-check of due-diligence answers | |
| CC4.2 Deficiencies communicated | Partial | Numbered fixes list reviewed daily; deviations in OQ reports | Formal tracking with owner and due date in the compliance platform |

### CC5 Control activities
| Criterion | Status | What exists | What is missing |
|---|---|---|---|
| CC5.1 Controls selected to reduce risk | Have | Row-level security on every table, workflow guards, e-signatures with re-authentication, soft delete only | |
| CC5.2 Technology general controls | Partial | Migrations dev → production with dry run; pre-commit gate | Written SDLC policy |
| CC5.3 Policies and procedures deployed | Gap | SOP outlines only | Approved policies and SOPs (Day 10 writes them) |

### CC6 Logical and physical access
| Criterion | Status | What exists | What is missing |
|---|---|---|---|
| CC6.1 Logical access security | Have | Personal accounts, organisation isolation, row-level security, access per study, site and TMF section, blinded records, service key server-only | |
| CC6.2 Registration and authorisation of users | Have | Single-use, expiring, hashed invitations; leadership users invited at platform level, study users from the study | |
| CC6.3 Role changes and removal | Have | Role changes and deactivation audited by the database; CRO access with expiry date | Written leaver procedure (in the access policy) |
| CC6.4 Physical access | Have (inherited) | Hosting providers' data centres (Supabase on AWS, Vercel): carved out to their SOC 2 reports | Collect and file the providers' current SOC 2 Type II reports |
| CC6.5 Disposal of assets | Partial | Records never purged (GxP); laptops not managed | Device policy (encrypted disks, screen lock) for staff laptops |
| CC6.6 Protection against external threats | Have | HTTPS only (TLS 1.3, HSTS), security headers, account lockout, two-factor sign-in, inspector link plus access code with lockout | Full Content-Security-Policy (tracked gap) |
| CC6.7 Data transmission and movement | Have | TLS everywhere; exports via signed, expiring links; every download audited | |
| CC6.8 Malicious software | **Gap** | Files are hashed, not scanned | Malware scanning of uploads (intake, e-mail, API, import) before they can be opened; endpoint protection on staff laptops |

### CC7 System operations
| Criterion | Status | What exists | What is missing |
|---|---|---|---|
| CC7.1 Detection of vulnerabilities and configuration changes | **Gap** | none automated. On 2026-11-04 `npm audit` found 1 critical and 5 high advisories in production dependencies (Fix 10) | Automated dependency scanning (Dependabot) with a patch timeline (critical 7 days, high 30 days); yearly penetration test |
| CC7.2 Monitoring for anomalies | Partial | Failed sign-ins counted and admins alerted; lockout events; hosting logs | Log review routine; alerting on error rates |
| CC7.3 Evaluation of security events | Partial | Incident response procedure (draft) with severity levels | Approved procedure; incident log |
| CC7.4 Incident response | Partial | Same procedure; 72-hour client notification proposed | Contacts filled in; a tabletop exercise recorded |
| CC7.5 Recovery from incidents | Gap | Daily managed backups (provider) | Restore drill recorded (Day 7 runbook); recovery targets confirmed |

### CC8 Change management
| Criterion | Status | What exists | What is missing |
|---|---|---|---|
| CC8.1 Changes authorised, tested, approved, implemented | Partial | Plan before build; database changes dev first then production after dry run; build and tests must pass; IQ after release; release record with validation impact; guard hook blocks destructive operations | **Second-person approval**: today one person can change production. Compensating control until there is a second engineer: an independent QA reviewer approves each release record after the fact, plus branch protection on `main` |

### CC9 Risk mitigation
| Criterion | Status | What exists | What is missing |
|---|---|---|---|
| CC9.1 Business disruption | Gap | none | Business continuity plan (after the restore drill); cyber and E&O insurance |
| CC9.2 Vendors and business partners | Partial | Vendor (subprocessor) risk assessment (draft) | Verified rows, each provider's SOC 2 report filed, yearly review |

## Additional criteria

| Criterion | Status | What exists | What is missing |
|---|---|---|---|
| A1.1 Capacity | Partial | Measured export and import throughput (`docs/trust/evidence/demo-evidence.md`) | Capacity review of production database size before pilots |
| A1.2 Backups and environmental protections | Have | Daily managed database backups; private storage buckets | Point-in-time recovery confirmed on our plan |
| A1.3 Recovery testing | Gap | none | Restore drill, timed, recorded |
| C1.1 Confidential information identified and protected | Have | Organisation isolation, private buckets, blinded records, AI off by default except classification | |
| C1.2 Confidential information disposed of | Gap | The product never purges records (GxP) | Written operator procedure for removal at contract end, with a certificate |
| PI1.1–PI1.5 Processing integrity | Have | Server re-hash of every file; integrity check of every EMS file; workflow guards make status changes only through signed functions; server timestamps; reconciliation of imports by count and hash | |

## Order of work

1. **Now (code, Claude):** Fix 10 dependency upgrades; Dependabot; malware scanning design (CC6.8).
2. **Owner, this month:** pick Vanta or Drata; collect Supabase, Vercel, Anthropic and Resend SOC 2 reports; restore
   drill; name the independent QA reviewer; branch protection on `main`.
3. **Claude, with the SOPs (Day 10):** information security, access, change, incident, vendor, BCP, device and data
   disposal policies, written to match what the system already does.
4. **Owner:** code of conduct, org chart, training records, background checks, insurance.
5. Auditor engagement for Type I once policies are approved and 4–6 weeks of records exist.
