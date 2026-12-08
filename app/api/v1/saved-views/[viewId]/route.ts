import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { viewSchema } from "@/lib/api/savedViews";

const schema = z.object({ name: z.string().trim().min(1).max(80).optional(), view: viewSchema.optional() }).strict()
  .refine((b) => b.name !== undefined || b.view !== undefined, { message: "Nothing to change" });

// Rename a saved view or save the current view over it (NAV-09). Only its owner can (row-level security).
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ viewId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).viewId);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.from("navigator_saved_views").update(body).eq("id", id).is("removed_at", null).select("id, name, view, updated_at").maybeSingle();
  if (error) throw error.code === "23505" ? invalidRequest("You already have a view with that name") : dbError(error);
  if (!data) throw notFound();
  return Response.json(data);
});
