import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { isoDate } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 65b: add a participant together with the consent they signed (consent comes before any screening procedure).
// One database function creates the participant (status Screening) and the first consent record, and audits both.
const schema = z.object({
  site_id: z.string().uuid(),
  study_id: z.string().uuid(),
  participant_code: z.string().trim().min(1, "Enter the participant code").max(40),
  full_name: z.string().trim().min(1, "Enter the participant's name").max(200),
  email: z.string().trim().email("Enter a valid email address").max(320),
  phone: z.string().trim().max(40).default(""),
  language_preference: z.enum(["en", "es"]).default("en"),
  consent: z.object({
    form_id: z.string().uuid(),
    signed_on: isoDate,
    consent_by: z.string().trim().min(2, "Enter the name of the person who took consent").max(200),
    language: z.string().trim().min(2).max(40).default("en"),
    notes: z.string().trim().max(2000).default(""),
  }),
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("site360_add_participant", {
    p_site: body.site_id, p_study: body.study_id, p_code: body.participant_code, p_name: body.full_name, p_email: body.email,
    p_phone: body.phone, p_language: body.language_preference, p_form: body.consent.form_id, p_signed_on: body.consent.signed_on,
    p_consent_by: body.consent.consent_by, p_consent_language: body.consent.language, p_notes: body.consent.notes,
  });
  if (error) throw site360DbError(error);
  return Response.json({ id: data }, { status: 201 });
});
