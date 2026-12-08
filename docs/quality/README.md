# Trial360 quality management system: vendor SOPs

These are Trial360's own procedures as the supplier of TMF360. They govern how the product is built, released,
operated and supported. Customers write their own SOPs for using TMF360. `docs/validation/sop-outlines.md` maps
those customer SOPs to TMF360 screens.

| | |
|---|---|
| Status | **Draft v0.1**, prepared 2026-10-14. Each SOP becomes effective on approval (SOP-001). |
| Approval | Author: System Owner. Approver: QA reviewer, independent of the author. |
| Review | Every 2 years, after a Critical incident, or when a regulation or the process changes |

## SOP register

| No. | Title | Replaces / builds on |
|---|---|---|
| [SOP-001](SOP-001-document-control.md) | Document control and records | — |
| [SOP-002](SOP-002-system-validation.md) | Computerised system validation | `docs/validation/validation-plan.md`, `iq-oq-pq-protocol.md` |
| [SOP-003](SOP-003-change-and-release.md) | Change control and release management | `docs/validation/change-control.md`, `docs/trust/release-management.md` |
| [SOP-004](SOP-004-deviation-capa.md) | Deviations, defects and CAPA | — |
| [SOP-005](SOP-005-incident-management.md) | Incident management and customer notification | `docs/enterprise/incident-response.md` |
| [SOP-006](SOP-006-backup-restore-continuity.md) | Backup, restore and business continuity | `docs/enterprise/sla.md` |
| [SOP-007](SOP-007-access-and-security.md) | Vendor access to production and information security | `docs/trust/security-architecture.md` |
| [SOP-008](SOP-008-training.md) | Training and qualification of personnel | — |
| [SOP-009](SOP-009-ai-model-management.md) | Management of AI capabilities | `docs/trust/ai-description.md` |
| [SOP-010](SOP-010-supplier-management.md) | Supplier (subprocessor) management | `docs/enterprise/vendor-risk-assessment.md` |

## Roles used in every SOP

| Role | Held by (2026-10-14) | Notes |
|---|---|---|
| System Owner | Rohit Godiya | Accountable for TMF360 and its validated state |
| Developer | Rohit Godiya, using an AI coding assistant (Claude Code) under SOP-003 | The person who commits is accountable for every change, whoever or whatever drafted it |
| QA reviewer | **To be appointed** (independent consultant until a hire) | Approves SOPs, validation documents, Re-test releases and CAPA closure. Must not be the author of what they approve. |
| Incident lead | System Owner; a named deputy when unavailable | SOP-005 |

Trial360 is a small company. Until the QA reviewer is appointed, every QA approval named in these SOPs is open. It is
recorded as open, not done by the author.
