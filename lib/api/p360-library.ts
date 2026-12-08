// Participant360 questionnaire library: shared route helpers (Part 46, docs/part46-plan.md).
// Every write goes through a p360_* database function that checks the role, freezes published versions and writes
// p360_audit_trail. The TypeScript check runs first so an import lists all of its problems at once (P46-3).
import { z } from "zod";
import { invalidRequest } from "./http";
import { parseQuestionnaire } from "../p360/questionnaire";

export const detailsSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullish(),
  kind: z.enum(["scheduled", "event"]).default("scheduled"),
  copyright_owner: z.string().trim().max(300).nullish(),
  licence_ref: z.string().trim().max(300).nullish(),
  licence_expires: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  languages: z.array(z.enum(["en", "es"])).min(1).default(["en"]).refine((l) => l.includes("en"), "English is always included"),
  estimated_minutes: z.number().int().min(1).max(240).nullish(),
});
export type Details = z.infer<typeof detailsSchema>;

export const reasonSchema = z.object({ reason: z.string().trim().min(1, "Give a reason").max(1000) });

/** The questionnaire must pass the TypeScript subset check before it reaches the database. */
export function requireSupported(q: unknown) {
  const r = parseQuestionnaire(q);
  if (!r.ok) {
    throw invalidRequest(
      r.problems.length === 1 ? `The questionnaire can't be used: ${r.problems[0]}` : `The questionnaire can't be used (${r.problems.length} problems).`,
      { problems: r.problems },
    );
  }
  return r.items;
}

export const detailsArgs = (d: Details) => ({
  p_name: d.name,
  p_description: d.description ?? null,
  p_kind: d.kind,
  p_copyright_owner: d.copyright_owner ?? null,
  p_licence_ref: d.licence_ref ?? null,
  p_licence_expires: d.licence_expires ?? null,
  p_languages: d.languages,
  p_estimated_minutes: d.estimated_minutes ?? null,
});

export const VERSION_LIST_COLUMNS =
  "id, instrument_id, version_label, status, content_hash, change_note, created_at, updated_at, published_at, published_by, publish_reason, retired_at, retire_reason, view_period_days, allow_read_aloud, fixed_text_size, show_trend, adaptive";
export const INSTRUMENT_COLUMNS =
  "id, org_id, name, description, kind, copyright_owner, licence_ref, licence_expires, languages, estimated_minutes, created_at, updated_at";
