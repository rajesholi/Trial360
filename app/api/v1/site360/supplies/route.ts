import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { isoDate } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 62a (D211): add an investigational product item (a product and lot) to a study at the caller's site.
// The database function checks the site, study and role, starts the balance at 0 and writes the audit entry.
const schema = z.object({
  study: z.string().uuid(),
  item_name: z.string().trim().min(2, "Enter the product name").max(200),
  lot_number: z.string().trim().max(100).default(""),
  expiry_date: isoDate.nullish(),
  storage_condition: z.string().trim().max(200).default(""),
  unit: z.string().trim().max(40).default("units"),
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("site360_ip_add_item", {
    p_study: body.study, p_item_name: body.item_name, p_lot: body.lot_number, p_expiry: body.expiry_date ?? null,
    p_storage: body.storage_condition, p_unit: body.unit,
  });
  if (error) throw site360DbError(error);
  return Response.json(data, { status: 201 });
});
