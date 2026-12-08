import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

type Params = { params: Promise<{ id: string }> };
const uuid = z.string().uuid();

// Site staff: one participant's timeline (Part 48): every window with answers and follow-up, and PI reviews.
export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const { id } = await params;
  if (!uuid.safeParse(id).success) throw invalidRequest("Invalid participant.");
  const { data, error } = await ctx.db.rpc("p360_participant_timeline", { p_participant: id });
  if (error) throw p360DbError(error);
  return Response.json(data);
});

const schema = z.object({ note: z.string().trim().min(3, "Add a note (at least 3 characters).").max(2000) });

// Investigator or PI: record a PI review, which clears the "missed in a row" flag.
export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const { id } = await params;
  if (!uuid.safeParse(id).success) throw invalidRequest("Invalid participant.");
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("p360_record_pi_review", { p_participant: id, p_note: body.note });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true, id: data }, { status: 201 });
});
