# TMF360 document ingestion API

For systems that send documents to a sponsor's TMF360: CTMS, eQMS, safety databases and similar. Version 1.

## What it does
The API puts documents into the study's **Document Intake**, exactly like a person uploading them:
- The server re-computes the file's SHA-256 and refuses any mismatch.
- It runs the duplicate checks.
- It records the receipt in the audit trail.

Nothing is filed automatically. The study team indexes each item (record type, metadata) and files it, so the same
validation, QC and signatures apply as for manual intake.

## Authentication
An administrator of the sponsor organisation creates a key in TMF360:
**TMF Configuration → Ingestion API keys → Create API key.**
- **One time only:** the key (`t360_` followed by 40 letters and digits) is shown once. Store it in your secret store.
- **Scope:** a key belongs to one organisation and can only send documents.
- **Revoking:** revoked keys stop working at once.

Send the key with every request:

```
X-API-Key: t360_...
```

Base URL: `https://www.trial360os.com/api/v1`. Requests and responses are JSON (UTF-8).

## Sending a document (two steps)

### 1. Get an upload URL
```
POST /ingest/uploads
{
  "study_code": "T003",
  "file_name": "Monitoring visit report 101.pdf",
  "file_size_bytes": 482113,
  "file_hash": "<lowercase SHA-256 hex of the file>"
}
```
`201` → `{ "file_path": "...", "upload_url": "https://...", "token": "...", "already_stored": false }`

Upload the file bytes with `PUT` to `upload_url`, with the file's content type. If `already_stored` is `true`, the same
file is already stored; skip the upload.

Accepted file types are PDF, Word, Excel, PowerPoint, text, CSV, PNG, JPEG and TIFF, up to 30 MB.

### 2. Register the document
```
POST /ingest/documents
{
  "study_code": "T003",
  "file_path": "<file_path from step 1>",
  "file_name": "Monitoring visit report 101.pdf",
  "file_type": "application/pdf",
  "file_hash": "<same SHA-256>",
  "file_size_bytes": 482113,
  "source_system": "CTMS",
  "external_id": "MVR-2026-0412",
  "artifact_num": "05.04.03",
  "title": "Monitoring Visit Report - Site 101 - Visit 3",
  "version_label": "1.0",
  "effective_date": "2026-10-02",
  "notes": "Interim monitoring visit"
}
```
`201` → `{ "id": "...", "status": "received", "verification_status": "verified", "duplicate_status": "none", ... }`

`artifact_num`, `title`, `version_label`, `effective_date` and `notes` are optional. They are suggestions; the person
filing the item confirms or changes them.

`duplicate_status` is:
- `warning` if the same file or file name is already in the TMF;
- `blocked` if the same file is already Final (the team will reject it).

### Check the status
```
GET /ingest/documents/{id}
```
→ `{ "status": "received" | "indexed" | "filed" | "rejected", "rejected_reason": ..., "document_id": ..., "document_number": ... }`

When the item is filed, `document_number` is the TMF document ID.

## Errors
Errors return `{ "error": { "code", "message" } }`:

| Code | Meaning |
|---|---|
| 400 | Invalid request: wrong hash, missing file, file type not accepted, or the study is closed, archived or a training study |
| 401 | Missing, invalid or revoked key |
| 404 | Study or item not found for this key's organisation |
| 409 | The same file is already waiting in intake for this study |

## Audit
- **Receipt:** each received document is recorded in the audit trail as "Document received via API". The entry shows the key's name, the source system and the external ID.
- **Keys:** creating and revoking keys is audited.
- **Usage:** each key shows when it was last used.
