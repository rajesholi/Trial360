# Escrow deposit procedure (DRAFT)

Supports due-diligence knockout "no data escrow or equivalent continuity protection" and DR/BCP gap G4. The escrow
agreement itself (agent, fees, release triggers, beneficiaries) is signed by the company with counsel; this procedure
says what is deposited, how often, and how a deposit is verified.

## 1. What is deposited

| Item | Content | How produced |
|---|---|---|
| Source code | The `main` branch at the deposited commit, full git history | `git bundle create tmf360-<date>.bundle --all` |
| Database structure | Every migration in `supabase/migrations/`, plus a schema-only dump of production | Included in the bundle; `supabase db dump --linked --schema public` (schema only, no client data) |
| Build and operating instructions | `CLAUDE.md`, `docs/api-conventions.md`, `docs/quality/` (SOPs), `docs/validation/` (validation package), the environment-variable inventory (names and where each value comes from, never the values) | Included in the bundle; inventory as a separate file |
| Third-party list | `package.json`, `package-lock.json`; hosting providers and plans | Included in the bundle |
| Verification evidence | The deposit manifest (below) and the result of the verification build | Generated at each deposit |

Client data is **not** deposited: each client keeps its own complete copy through the transfer package
(`docs/trust/exit-and-archiving.md`). If a client contract requires data escrow, that client's transfer package is
deposited separately under that contract.

## 2. When

- **Quarterly**, and within 10 working days after a release marked "Re-test" (SOP-003).
- An extra deposit at the start of each new client contract that names escrow.

## 3. Steps

1. Choose the commit: the latest production release (its IQ result is recorded in Releases & validation).
2. Create the bundle and the schema-only dump. Check that the dump contains no rows: it must be structure only.
3. Write the manifest: date, commit hash, release name, file names with SHA-256, the person depositing.
4. **Verification build:** in a clean folder, clone from the bundle, `npm ci`, `npm run build` with placeholder
   environment values; record the result in the manifest.
5. Encrypt the deposit for the escrow agent (agent's public key or their upload portal) and upload.
6. Keep the agent's receipt with the manifest as a quality record (SOP-001).

## 4. Release triggers (to be fixed in the agreement)

Recommended: the company becomes insolvent or ceases trading; it stops supporting the product without a successor;
it fails to fix a Critical defect within the agreed time after written notice.

## 5. Records

Deposit manifests, verification build results, agent receipts, kept for the life of the service.
