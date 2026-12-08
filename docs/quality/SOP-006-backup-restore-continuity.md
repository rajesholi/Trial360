# SOP-006 Backup, restore and business continuity

| | |
|---|---|
| Version | 0.1 draft, 2026-10-14 |
| Owner | System Owner |
| Approver | QA reviewer |

## 1. Purpose
Makes sure TMF360 records, including files, metadata, the audit trail and signatures, can be recovered after loss
or corruption within the agreed times. Also makes sure the service can continue, or be handed over, if Trial360
cannot run it.

## 2. Targets

| Target | Value | Notes |
|---|---|---|
| Recovery point objective (RPO) | ≤ 24 hours | Daily database backups. Point-in-time recovery, where enabled on the database plan, reduces this to minutes. |
| Recovery time objective (RTO) | ≤ 4 hours | From the decision to restore until the service is back and IQ passes |
| Availability | 99.5 % monthly | `docs/enterprise/sla.md` |

## 3. What is backed up

| Data | Mechanism | Owner |
|---|---|---|
| Database: records, metadata, audit trail, signatures, accounts | Supabase managed daily backups; point-in-time recovery if enabled on the plan | Supabase (provider), verified by Trial360 |
| Document files and export packages | Supabase Storage (private buckets) | Supabase. Storage is **not** included in database backups; see §4 step 3. |
| Application code and migrations | GitHub and a local clone | Trial360 |
| Hosting configuration and secrets | Vercel environment settings; a sealed offline copy of the secrets list (names and where to rotate them, never the values in plain text) | Trial360 |

## 4. Procedure

### 4.1 Routine checks
1. **Monthly.** Check that the latest database backups exist in the Supabase dashboard. Record the date of the
   latest backup.
2. **Before each release with a migration.** Note the latest backup time in the release record.

### 4.2 Storage copy
3. **Storage copy.** Weekly, copy the private storage buckets to a second location under Trial360's control, with
   encryption at rest and access limited to the System Owner. Verify the copied files against the SHA-256 hashes
   that TMF360 records for each file version.
   > **Open item:** the second location is to be chosen by the System Owner. Until then, the restore drill (step 4)
   > covers the database only, and this gap is stated in the DR/BCP plan.

### 4.3 Restore drill
4. **Restore drill.** Run at least once a year, before each new customer's pilot, and after any change of database
   plan or provider:
   1. Restore the latest PROD backup to a scratch Supabase project.
   2. Run `scripts/iq-check.sql` against it. Every row must be PASS, including the audit hash chain.
   3. Spot-check 10 documents: the metadata matches, and the files open and match their recorded hash.
   4. Record the start and end times. The elapsed time is the measured RTO.
   5. Delete the scratch project after the drill. It holds production data.

   The drill record is a quality record (SOP-001). A failed drill is a Critical deviation (SOP-004).

### 4.4 Real restore
5. **Real restore.** If production data is lost or corrupted:
   1. Declare an incident (SOP-005).
   2. Restore under the System Owner's decision.
   3. Run IQ before reopening.
   4. Tell customers the recovery point. Changes after it must be re-entered, and are identified from the audit
      trail and from customer records.

## 5. Business continuity
- **Key person.** Trial360 depends on one person today. To mitigate this:
  - production access is documented (SOP-007)
  - a named deputy has sealed emergency access to the credentials vault
  - source code and data escrow is arranged with release triggers (insolvency, discontinuation, unremedied failure
    to support)
- **Provider failure.** Vercel can be replaced by any Node.js host from the repository. A Supabase failure is
  covered by restoring the backups (§4) into a new Postgres project from the migrations in the repository.
- **Customer exit.** Customers can export their full TMF at any time: ZIP packages with metadata, audit trail and
  hash manifest, and the eTMF-EMS exchange. See `docs/trust/exit-and-archiving.md`.

## 6. Records produced
Monthly backup checks; storage copy logs; restore drill reports with measured RTO; the DR/BCP plan.

## 7. References
21 CFR 11.10(c); EU GMP Annex 11 §7.2 and §16; ICH E6(R3) record retention.
