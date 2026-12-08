import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";

const uuid = z.string().uuid();

// Site staff: Participant360 safety alerts (Part 50). GET ?study=<uuid>: alerts, settings, rules, the questions rules
// can use and the staff who can own alerts. (Alert emails are sent after each answer and by the scheduled job.)
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const study = new URL(req.url).searchParams.get("study");
  const [{ data: canWork }, { data: canSetup }, studies] = await Promise.all([
    ctx.db.rpc("p360_library_can_edit", { p_org: ctx.orgId }),
    ctx.db.rpc("p360_library_can_publish", { p_org: ctx.orgId }),
    ctx.db.from("studies").select("id, study_id, protocol").eq("org_id", ctx.orgId).order("study_id"),
  ]);
  if (studies.error) throw p360DbError(studies.error);
  const base = { can_work: !!canWork, can_setup: !!canSetup, studies: studies.data ?? [] };
  if (!study) return Response.json({ ...base, alerts: [], settings: null, rules: [], versions: [], staff: [] });
  if (!uuid.safeParse(study).success) throw invalidRequest("Invalid study.");

  const [alerts, settings, rules, versions, staff] = await Promise.all([
    ctx.db.rpc("p360_alert_list", { p_study: study }),
    ctx.db.from("p360_alert_settings").select("owner_id, backup_id, escalate_hours, close_hours, updated_at").eq("study_id", study).maybeSingle(),
    ctx.db.from("p360_alert_rules").select("id, instrument_version_id, link_id, operator, value, level, label, active, add_reason, created_at, retired_at, retire_reason")
      .eq("study_id", study).order("created_at", { ascending: false }),
    ctx.db.from("instrument_versions")
      .select("id, version_label, status, instruments!inner(name, org_id), instrument_items(link_id, label_en, item_type, options_json, item_order)")
      .eq("instruments.org_id", ctx.orgId).in("status", ["published", "retired"]),
    ctx.db.from("user_roles").select("user_id, full_name, email, role").eq("org_id", ctx.orgId).eq("is_active", true)
      .in("role", ["Site Coordinator", "Investigator", "PI"]).order("full_name"),
  ]);
  for (const r of [alerts, settings, rules, versions, staff]) if (r.error) throw p360DbError(r.error);
  return Response.json({
    ...base, alerts: alerts.data ?? [], settings: settings.data, rules: rules.data ?? [], staff: staff.data ?? [],
    versions: (versions.data ?? []).map((v) => {
      const i = v.instruments as unknown as { name: string };
      const items = ((v.instrument_items ?? []) as { link_id: string; label_en: string | null; item_type: string; options_json: unknown; item_order: number }[])
        .filter((it) => ["integer", "decimal", "boolean", "choice"].includes(it.item_type)).sort((a, b) => a.item_order - b.item_order);
      return { id: v.id, version_label: v.version_label, status: v.status, name: i.name, items };
    }),
  });
});

const settingsSchema = z.object({
  study_id: uuid,
  owner_id: uuid.nullable(),
  backup_id: uuid.nullable(),
  escalate_hours: z.number().int().min(1).max(24),
  close_hours: z.number().int().min(1).max(168),
});

// Investigator or PI: who owns alerts for the study, the backup, and the hours.
export const PUT = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, settingsSchema);
  const { error } = await ctx.db.rpc("p360_save_alert_settings", {
    p_study: b.study_id, p_owner: b.owner_id, p_backup: b.backup_id, p_escalate_hours: b.escalate_hours, p_close_hours: b.close_hours,
  });
  if (error) throw p360DbError(error);
  return Response.json({ ok: true });
});
