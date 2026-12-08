import { randomBytes } from "node:crypto";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/api/auth";
import { conflict, handle, notFound, parseBody } from "@/lib/api/http";
import { findExistingAccount, messageForInviter } from "@/lib/api/existingAccount";
import { serviceClient } from "@/lib/api/service";
import { linkOrigin } from "@/lib/siteUrl";

// Creates a Site360 sign-up link. Platform admins only, identified by their session
// (previously guarded by a browser-visible secret with a hard-coded fallback).
// Part 43 F: from a Site360 demo request ("Convert to Client"), the link records the demo and the demo becomes Converted.
const schema = z.object({
  site_name: z.string().trim().min(1, "site_name is required").max(300),
  email: z.string().trim().email("A valid email is required"),
  demo_request_id: z.string().uuid().optional(),
});

export const POST = handle(async (req: Request) => {
  const { user, db: userDb } = await requirePlatformAdmin(req);
  const body = await parseBody(req, schema);
  // Fix 14: refuse an email that already has a login (for example a TMF360 account), before the link is sent.
  const taken = messageForInviter(await findExistingAccount(body.email), "platform");
  if (taken) throw conflict(taken);

  if (body.demo_request_id) {
    const { data: demo, error } = await userDb.from("site360_demo_requests").select("id").eq("id", body.demo_request_id).maybeSingle();
    if (error) throw error;
    if (!demo) throw notFound("Demo request not found");
  }

  const token = randomBytes(24).toString("base64url");
  const expires_at = new Date(Date.now() + 7 * 86_400_000).toISOString();
  const { error } = await serviceClient().from("site360_signup_tokens").insert([{
    token, site_name: body.site_name, email: body.email, expires_at, used: false, created_by: user.email,
    demo_request_id: body.demo_request_id ?? null,
  }]);
  if (error) throw error;

  if (body.demo_request_id) {
    const upd = await userDb.from("site360_demo_requests").update({ status: "Converted" }).eq("id", body.demo_request_id);
    if (upd.error) throw upd.error;
  }

  return Response.json({ signup_url: `${linkOrigin(req)}/site360/signup?token=${token}`, token });
});
