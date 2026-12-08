import { randomBytes } from "node:crypto";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/api/auth";
import { conflict, handle, notFound, parseBody } from "@/lib/api/http";
import { findExistingAccount, messageForInviter } from "@/lib/api/existingAccount";
import { serviceClient } from "@/lib/api/service";
import { linkOrigin } from "@/lib/siteUrl";

// Creates a TMF360 sign-up link. Platform admins only, identified by their session
// (previously guarded by a "secret" sent from the browser, i.e. public).
// Part 43 C: from a demo request ("Convert to Client"), the link records the demo and the demo becomes Converted.
const schema = z.object({
  org_name: z.string().trim().max(300).default(""),
  email: z.string().trim().email().or(z.literal("")).default(""),
  demo_request_id: z.string().uuid().optional(),
});

export const POST = handle(async (req: Request) => {
  const { user, db: userDb } = await requirePlatformAdmin(req);
  const body = await parseBody(req, schema);
  // Fix 14: refuse an email that already has a login, before the link is sent.
  if (body.email) {
    const taken = messageForInviter(await findExistingAccount(body.email), "platform");
    if (taken) throw conflict(taken);
  }

  if (body.demo_request_id) {
    const { data: demo, error } = await userDb.from("demo_requests").select("id").eq("id", body.demo_request_id).maybeSingle();
    if (error) throw error;
    if (!demo) throw notFound("Demo request not found");
  }

  const token = randomBytes(32).toString("hex");
  const expires_at = new Date(Date.now() + 7 * 86_400_000).toISOString();
  const { error } = await serviceClient().from("signup_tokens").insert([{
    token, org_name: body.org_name, email: body.email, expires_at, created_by: user.email,
    demo_request_id: body.demo_request_id ?? null,
  }]);
  if (error) throw error;

  if (body.demo_request_id) {
    // As the admin's session, so the platform-admin policy applies.
    const upd = await userDb.from("demo_requests").update({ status: "Converted" }).eq("id", body.demo_request_id);
    if (upd.error) throw upd.error;
  }

  return Response.json({ token, signup_url: `${linkOrigin(req)}/signup?token=${token}`, expires_at, ...body });
});
