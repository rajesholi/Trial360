import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { forbidden, handle, notFound, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { isfReauthenticate } from "@/app/api/v1/isf/_lib/isf";

// Part 64a: the PI signs one or more delegations of a study. The password is checked here (ISF signature check:
// failed tries are logged, 5 in 15 minutes block), which writes a single-use proof; the database function consumes it,
// re-checks that the caller is the study's PI and writes one audit entry per delegation.
const schema = z.object({
  study: z.string().uuid(),
  ids: z.array(z.string().uuid()).min(1, "Choose at least one delegation to sign").max(200),
  password: z.string().min(1, "Enter your password").max(200),
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);

  const { data: site } = await ctx.db.from("sites").select("id").eq("org_id", ctx.orgId).limit(1).maybeSingle();
  if (!site) throw notFound("That study is not one of this site's studies");
  // Refuse before asking for the password when the caller is not the PI (the database checks again).
  const { data: isPi, error: piErr } = await ctx.db.rpc("site360_is_study_pi", { p_org: ctx.orgId, p_study: body.study });
  if (piErr) throw site360DbError(piErr);
  if (isPi !== true) throw forbidden("Only the study's PI can sign the delegation log");

  const proof = await isfReauthenticate(ctx, body.password, "site_delegation_sign", { orgId: ctx.orgId, siteId: site.id, studyId: body.study });
  const { data, error } = await ctx.db.rpc("site360_delegation_sign", { p_study: body.study, p_ids: [...new Set(body.ids)], p_proof: proof });
  if (error) throw site360DbError(error);
  return Response.json({ signed: data });
});
