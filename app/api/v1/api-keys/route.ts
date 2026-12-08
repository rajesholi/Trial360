import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { generateKey } from "@/lib/api/apikey";
import { dbError, reason } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";

const COLUMNS = "id, name, key_prefix, scopes, last_used_at, revoked_at, revoke_reason, created_at, created_by";

// Ingestion API keys of the organisation (Part 26, MIG-10). Administrators only; the key hash is never returned.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "manage_roles");
  const { data, error } = await ctx.db.from("api_keys").select(COLUMNS).eq("org_id", ctx.orgId).order("created_at", { ascending: false });
  if (error) throw dbError(error);
  return Response.json({ data });
});

const schema = z.object({ name: z.string().trim().min(2).max(100), reason }).strict();

// Creates a key. The key is returned once, in this response; only its SHA-256 is stored. Audited by the database.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "manage_roles");
  const body = await parseBody(req, schema);
  const k = generateKey();
  const { data, error } = await ctx.db.from("api_keys")
    .insert([{ org_id: ctx.orgId, name: body.name, key_prefix: k.prefix, key_hash: k.hash, scopes: ["intake"], change_reason: body.reason }])
    .select(COLUMNS).single();
  if (error) throw dbError(error);
  return Response.json({ ...data, key: k.key }, { status: 201 });
});
