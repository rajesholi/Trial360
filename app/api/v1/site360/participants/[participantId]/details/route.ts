import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 65d (docs/part65-plan.md): correct a participant's name, email, phone or language with a reason. The database
// records what changed and why in the audit trail, and refuses an email change once the Participant360 login exists.
const schema = z.object({
  full_name: z.string().trim().min(1, "Enter the participant's name").max(200),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address").max(320)]).default(""),
  phone: z.string().trim().max(40).default(""),
  language_preference: z.enum(["en", "es"]).default("en"),
  reason: z.string().trim().min(3, "Give a reason of at least 3 characters").max(1000),
});

export const POST = handle(async (req: Request, { params }: { params: Promise<{ participantId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).participantId);
  const body = await parseBody(req, schema);
  const { error } = await ctx.db.rpc("site360_update_participant", {
    p_participant: id, p_name: body.full_name, p_email: body.email, p_phone: body.phone, p_language: body.language_preference, p_reason: body.reason,
  });
  if (error) throw site360DbError(error);
  return Response.json({ ok: true });
});
