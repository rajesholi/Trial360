import { z } from "zod";
import { hasPermission } from "@/lib/permissions";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { dbError, idParam } from "@/lib/api/db";
import { handle, notFound, parseBody } from "@/lib/api/http";

type Params = { params: Promise<{ documentId: string }> };

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("checkout"), note: z.string().trim().max(500).optional() }).strict(),
  z.object({ action: z.literal("cancel") }).strict(),
  z.object({ action: z.literal("release"), reason: z.string().trim().min(3, "Give a reason of at least 3 characters").max(2000) }).strict(),
]);

async function state(ctx: Awaited<ReturnType<typeof requireUser>>, id: string) {
  const { data: doc, error } = await ctx.db.from("documents").select("id, status, checked_out_by, checked_out_at, checkout_note")
    .eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw dbError(error);
  if (!doc) throw notFound();
  let holder: string | null = null;
  if (doc.checked_out_by) {
    const { data: who } = await ctx.db.from("user_roles").select("full_name, email").eq("user_id", doc.checked_out_by).limit(1).maybeSingle();
    holder = (who?.full_name as string | null)?.trim() || (who?.email as string | null) || "another user";
  }
  return {
    status: doc.status, checked_out: !!doc.checked_out_by, by_me: doc.checked_out_by === ctx.user.id, holder,
    checked_out_at: doc.checked_out_at, note: doc.checkout_note,
    can_checkout: !doc.checked_out_by && doc.status === "Draft" && hasPermission(ctx.role, "upload_document"),
    can_release: !!doc.checked_out_by && doc.checked_out_by !== ctx.user.id && hasPermission(ctx.role, "manage_roles"),
  };
}

// Part 33c (D151): check-out / check-in of Draft documents. Check-in after a new file happens in POST /documents/:id/file.
export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  return Response.json(await state(ctx, idParam((await params).documentId)));
});

export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).documentId);
  const b = await parseBody(req, schema);
  if (b.action === "checkout") requirePermission(ctx, "upload_document");
  if (b.action === "release") requirePermission(ctx, "manage_roles");
  const { error } = b.action === "checkout"
    ? await ctx.db.rpc("checkout_document", { p_doc: id, p_note: b.note ?? null })
    : b.action === "cancel"
      ? await ctx.db.rpc("checkin_document", { p_doc: id, p_cancelled: true })
      : await ctx.db.rpc("release_checkout", { p_doc: id, p_reason: b.reason });
  if (error) throw dbError(error);
  return Response.json(await state(ctx, id));
});
