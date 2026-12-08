// Ingestion API keys (Part 26, MIG-10, D94). A key belongs to one organisation and may only ingest documents into
// Document Intake. Only its SHA-256 is stored; the key itself is shown once when it is created.
import { createHash, randomBytes } from "node:crypto";
import { ApiError, invalidRequest, notFound, unauthenticated } from "./http";
import { serviceClient } from "./service";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export const KEY_PATTERN = /^t360_[A-Za-z0-9]{40}$/;
export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

/** A new key: "t360_" + 40 random letters/digits, its display prefix and its hash. */
export function generateKey() {
  const bytes = randomBytes(40);
  const key = "t360_" + Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
  return { key, prefix: key.slice(0, 11), hash: hashKey(key) };
}

export type ApiKeyContext = { keyId: string; orgId: string; name: string };

/** Authenticates a request by its X-API-Key header (never a user session). */
export async function requireApiKey(req: Request): Promise<ApiKeyContext> {
  const key = req.headers.get("x-api-key")?.trim() ?? "";
  if (!KEY_PATTERN.test(key)) throw unauthenticated("Send a valid API key in the X-API-Key header");
  const svc = serviceClient();
  const { data } = await svc.from("api_keys").select("id, org_id, name, scopes, revoked_at").eq("key_hash", hashKey(key)).maybeSingle();
  if (!data || data.revoked_at || !(data.scopes as string[]).includes("intake")) throw unauthenticated("This API key is not valid");
  await svc.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return { keyId: data.id, orgId: data.org_id, name: data.name };
}

export type IngestStudy = { id: string; study_id: string; org_id: string };

/** The key's study by its code. Closed, archived and training studies refuse ingestion. */
export async function ingestStudy(key: ApiKeyContext, studyCode: string): Promise<IngestStudy> {
  const { data: s } = await serviceClient().from("studies").select("id, study_id, org_id, closed_at, lifecycle_status, is_training")
    .eq("org_id", key.orgId).eq("study_id", studyCode).maybeSingle();
  if (!s) throw notFound("Study not found");
  if (s.closed_at || s.lifecycle_status === "Archived") throw invalidRequest("This study is closed; it does not accept documents");
  if (s.is_training) throw invalidRequest("Training studies do not accept documents through the API");
  return { id: s.id, study_id: s.study_id, org_id: s.org_id };
}

export const ALLOWED_EXT = /\.(pdf|docx?|xlsx?|pptx?|txt|csv|png|jpe?g|tiff?)$/i;
export const MAX_BYTES = 30 * 1024 * 1024;

/** Postgres errors from service-role writes, mapped like dbError() for the API caller. */
export function writeError(e: { code?: string; message: string }): ApiError {
  if (e.code === "23505") return new ApiError("conflict", "This file is already waiting in Document Intake for this study");
  return invalidRequest(e.message);
}
