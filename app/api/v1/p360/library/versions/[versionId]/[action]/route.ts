import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { ApiError, handle, notFound, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { reasonSchema } from "@/lib/api/p360-library";
import { bankFromVersion } from "@/lib/p360/adaptive";

type Params = { params: Promise<{ versionId: string; action: string }> };

const ACTIONS: Record<string, string> = {
  publish: "p360_publish_version",   // Investigator / PI: draft -> published (frozen)
  retire: "p360_retire_version",     // Investigator / PI: published -> retired
  discard: "p360_discard_draft",     // editors: draft -> discarded (soft delete)
};

// Publish, retire or discard a version, with a reason (written to p360_audit_trail by the database).
export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const { versionId, action } = await params;
  const fn = ACTIONS[action];
  if (!fn) throw notFound();
  const id = idParam(versionId);
  const body = await parseBody(req, reasonSchema);
  // Part 60: an adaptive version is published only if its parameters still match its questions.
  if (action === "publish") {
    const { data: v } = await ctx.db.from("instrument_versions").select("questionnaire, adaptive").eq("id", id).maybeSingle();
    if (v?.adaptive) {
      const { problems } = bankFromVersion(v.questionnaire, v.adaptive);
      if (problems.length) throw new ApiError("invalid_request", "The adaptive parameters no longer match the questions. Load a new parameters file or remove them.", { problems });
    }
  }
  const { error } = await ctx.db.rpc(fn, { p_version: id, p_reason: body.reason });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true });
});

// Export: the version as a FHIR Questionnaire file (any version the user can read, drafts included).
export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const { versionId, action } = await params;
  if (action !== "export") throw notFound();
  const id = idParam(versionId);
  const { data, error } = await ctx.db.from("instrument_versions")
    .select("version_label, status, questionnaire, instruments(name)").eq("id", id).maybeSingle();
  if (error) throw p360DbError(error);
  if (!data?.questionnaire) throw notFound();
  const name = (data.instruments as unknown as { name?: string } | null)?.name ?? "questionnaire";
  const file = `${name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "questionnaire"}-v${data.version_label}.json`;
  return new Response(JSON.stringify(data.questionnaire, null, 2), {
    headers: { "content-type": "application/fhir+json; charset=utf-8", "content-disposition": `attachment; filename="${file}"` },
  });
});
