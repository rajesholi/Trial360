import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { INSTRUMENT_COLUMNS, VERSION_LIST_COLUMNS, detailsArgs, detailsSchema, requireSupported } from "@/lib/api/p360-library";
import sample from "@/lib/p360/samples/daily-symptom-diary.json";

// Site staff: the organisation's questionnaire library (Part 46). Reads run as the user (RLS: Site Coordinator,
// Investigator, PI of the organisation); discarded questionnaires are left out.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const [{ data: canEdit }, { data: canPublish }] = await Promise.all([
    ctx.db.rpc("p360_library_can_edit", { p_org: ctx.orgId }),
    ctx.db.rpc("p360_library_can_publish", { p_org: ctx.orgId }),
  ]);
  const { data, error } = await ctx.db.from("instruments")
    .select(`${INSTRUMENT_COLUMNS}, instrument_versions(${VERSION_LIST_COLUMNS})`)
    .eq("org_id", ctx.orgId).is("deleted_at", null).order("name");
  if (error) throw p360DbError(error);
  return Response.json({ can_edit: !!canEdit, can_publish: !!canPublish, instruments: data ?? [] });
});

const createSchema = detailsSchema.extend({
  source: z.enum(["blank", "sample", "import"]).default("blank"),
  questionnaire: z.unknown().optional(),
});

// Create a questionnaire: blank, from the sample diary, or from an imported FHIR file (checked first, P46-3).
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, createSchema);
  let questionnaire: unknown = null;
  if (body.source === "sample") questionnaire = { ...sample, title: body.name };
  if (body.source === "import") questionnaire = body.questionnaire;
  if (questionnaire !== null) requireSupported(questionnaire);
  const { data, error } = await ctx.db.rpc("p360_create_instrument", {
    p_org: ctx.orgId, ...detailsArgs(body), p_questionnaire: questionnaire,
  });
  if (error) throw p360DbError(error);
  return Response.json(data, { status: 201 });
});
