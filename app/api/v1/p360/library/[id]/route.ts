import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, notFound, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { INSTRUMENT_COLUMNS, VERSION_LIST_COLUMNS, detailsArgs, detailsSchema } from "@/lib/api/p360-library";

type Params = { params: Promise<{ id: string }> };

// One questionnaire with every version (FHIR JSON included), newest first.
export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).id);
  const { data, error } = await ctx.db.from("instruments")
    .select(`${INSTRUMENT_COLUMNS}, instrument_versions(${VERSION_LIST_COLUMNS}, questionnaire)`)
    .eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw p360DbError(error);
  if (!data) throw notFound();
  const versions = [...(data.instrument_versions ?? [])]
    .filter((v) => v.status !== "discarded")
    .sort((a, b) => Number(b.version_label) - Number(a.version_label));
  return Response.json({ ...data, instrument_versions: versions });
});

// Name, copyright and licence details (not part of a frozen version; changes are audited).
export const PATCH = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).id);
  const body = await parseBody(req, detailsSchema);
  const { error } = await ctx.db.rpc("p360_update_instrument", { p_instrument: id, ...detailsArgs(body) });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true });
});
