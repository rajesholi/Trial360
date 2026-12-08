# Restore drill runbook (PQ-12, SLA, SOC 2 A1.3 / CC7.5)

Proves that production can be recovered within the targets **RTO ≤ 4 hours** (time until the service works again)
and **RPO ≤ 24 hours** (most data that may be lost), and records the evidence. Run once before the first client goes
live, then yearly and after any change to hosting or backups.

Who: the system owner runs the provider steps (they need dashboard access and may cost money); Claude runs the
verification scripts and writes the report. Time needed: about half a day.

## What a restore must bring back

| Data | Where it lives | Covered by the database backup? |
|---|---|---|
| Records, metadata, audit trail, signatures, users | Supabase Postgres | Yes (daily backups; point-in-time recovery if enabled on the plan) |
| Login accounts | Supabase Auth (in the same database) | Yes |
| **Document files, export packages** | **Supabase Storage (buckets `Documents`, `exports`, `isf-documents`)** | **No.** Database backups do not contain Storage objects. Confirm this in the provider's documentation for our plan during step 1 |
| Application code | GitHub, Vercel | Yes (every deploy is kept; redeploy any commit) |
| Secrets and settings | Vercel environment variables, Supabase project settings | No: keep an offline, access-controlled record (names and where each value comes from, never values in git) |

If Storage objects are not backed up, **a provider incident that loses the bucket loses the files**, even though the
records come back. Until a file backup exists (DR/BCP plan, gap G1), the drill must say so in its result.

## Before the drill

1. In the Supabase dashboard note for the **production** project: plan, backup type (daily or point-in-time),
   retention, region. Screenshot it.
2. Decide the restore target: **a new, temporary Supabase project** (never restore over production). Restoring a
   backup to a new project is available on paid plans; check the cost.
3. Record the start time of the drill.

## Steps

| # | Step | Who | Record |
|---|---|---|---|
| 1 | Run the fingerprint on production: `npx supabase db query --linked -f scripts/restore-verify.sql` and save the output | Claude | Output file, time |
| 2 | Choose the restore point (the latest daily backup, or a point-in-time) and note it | Owner | Backup time = RPO evidence |
| 3 | **Start clock.** Restore that backup into the new temporary project | Owner | Start time |
| 4 | When the restore finishes, run the fingerprint on the restored project (`--db-url` of the new project) | Claude | Output file |
| 5 | Compare step 1 and step 4: every count equal or lower only by records created after the restore point; 0 broken audit-chain links; the same file-hash checksum if no documents were added since | Claude | Comparison table |
| 6 | Files: copy the `Documents` bucket to the restored project (from production, since files are not in the backup), or from the file backup once it exists | Owner + Claude | Method and time |
| 7 | Run `RESTORE_URL=… RESTORE_SERVICE_KEY=… node scripts/restore-verify-files.mjs 200` against the restored project: 200 random files re-hashed against `documents.file_hash` | Claude | Output: checked, matching, problems |
| 8 | Point a preview deployment at the restored project (Vercel preview with the restored URL and keys) and sign in; open a study, view a document, run an export | Owner + Claude | Screenshots |
| 9 | **Stop clock** when step 8 works. RTO = stop − start | Owner | Stop time |
| 10 | Delete the temporary project and the preview's environment variables | Owner | Time |

## Pass criteria

- RTO ≤ 4 hours and RPO ≤ 24 hours.
- Step 5: no unexplained difference; 0 broken audit-chain links.
- Step 7: 200 of 200 files match.
- Step 8: sign-in, document view and export work on the restored copy.

## Record (fill in)

| Item | Value |
|---|---|
| Date | |
| Production plan and backup type | |
| Restore point (UTC) | |
| Restore started / finished (UTC) | |
| Service usable (UTC) | |
| RTO achieved | |
| RPO achieved | |
| Fingerprint differences | |
| Files checked / matching | |
| File restore method | |
| Deviations | |
| Performed by | |
| Reviewed by (QA) | |

The completed record is filed as `docs/validation/restore-drill-<date>.md`, referenced from the DR/BCP plan,
the Part 11 matrix (11.10(c)) and the question bank (DD-088, DD-089).
