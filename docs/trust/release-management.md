# TMF360 — Release and change management for validated customers

| | |
|---|---|
| Status | **Draft** for system owner review. Prepared 2026-10-12 |
| Related | `docs/validation/change-control.md` (procedure), validation responsibility matrix (rows 12–14) |

## How a release is made
1. **Plan.** Each change starts from a written plan (`docs/partN-plan.md`) listing what changes and the
   requirements affected.
2. **Database first.** Migrations are applied to the development database, verified, dry-run against production
   with rollback, then applied to production.
3. **Gate.** The pre-commit check (build, isolation and style checks, due-diligence evidence check) and the unit,
   integration and end-to-end suites must pass. Each module's tests include a mutation check: the control is removed
   and the tests must fail. Authorization tests for every persona run on every release.
4. **Deploy.** Pushing the main branch deploys production.
5. **Qualify.** The IQ check runs against production after the deployment; the OQ run is recorded for releases with
   functional changes.
6. **Record.** Release notes with validation impact are published to customers (below).

Emergency security fixes follow the same gate; notice may follow the deployment.

## Validation impact rating
| Impact | Meaning | Customer action |
|---|---|---|
| **None** | No change to validated functions (e.g. wording, performance, internal refactoring with unchanged tests) | None; noted in release history |
| **Low** | New optional function, or change to a function the customer has not configured; existing behaviour unchanged | Review the release note; re-test only if the customer adopts the new function |
| **Re-test** | Change to a validated function's behaviour or to a control (audit trail, signatures, access, workflow) | Re-run the affected PQ / UAT scenarios before relying on the change |

Each release note lists the requirement IDs affected, so the customer can find the matching tests and their own
scenarios. Customer administrators see release notes in TMF360 and receive an e-mail for every **Low** or **Re-test**
release (Part 32d).

## Release note template

```
Release: <date> — <git commit>
Validation impact: None | Low | Re-test
Summary: <one paragraph in plain language>
Changes:
  - <change> (requirements: <IDs>)
Affected controls: <audit trail / signatures / access / workflow / none>
Customer action: <none / review / re-test scenarios ...>
Evidence: IQ <PASS n/n> on production <date>; OQ report <file> (if functional change)
Known issues: <none / ...>
```

## Customer configuration changes
Configuration (taxonomy version, plan templates, document types, required fields, workflow steps, thresholds,
permissions) is changed by the customer's administrators, needs a reason and is audited. The customer controls these
changes under its own change control (responsibility matrix row 14).

## Approval

| Role | Name | Signature | Date |
|---|---|---|---|
| System owner | | | |
