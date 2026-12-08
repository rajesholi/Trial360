import { NextRequest, NextResponse } from "next/server";
import { studyHealth, snapshotScopes } from "@/lib/api/health";
import { serviceClient } from "@/lib/api/service";
import { recheckFiles } from "@/lib/api/files";
import { notifyOverdueTasks } from "@/lib/api/notify";
import { backfillRenditions } from "@/lib/api/renditions";
import { backfillTextIndex } from "@/lib/api/textindex";
import { backfillIsfText } from "@/lib/api/isfText";

// Daily: re-run every study's readiness rules and store a health snapshot for the trend view (HLT-06).
// Fails closed without CRON_SECRET.
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const svc = serviceClient();
  const { data: studies, error } = await svc.from("studies").select("id, study_id, org_id").not("org_id", "is", null);
  if (error) return NextResponse.json({ error: "Could not list studies" }, { status: 500 });

  let ok = 0;
  const failed: string[] = [];
  for (const s of studies ?? []) {
    try {
      const { error: eErr } = await svc.rpc("evaluate_study", { p_study: s.id });
      if (eErr) throw eErr;
      const h = await studyHealth(svc, s);
      const { error: sErr } = await svc.from("health_snapshots").upsert(
        [{ org_id: s.org_id, study_id: s.id, taken_on: new Date().toISOString().slice(0, 10), indicators: h.values,
          scopes: snapshotScopes(h) }],
        { onConflict: "study_id,taken_on" });
      if (sErr) throw sErr;
      ok++;
    } catch {
      failed.push(s.id);
    }
  }
  // Expired export packages (EXP-04): remove the stored copies; the job rows and the audit trail of
  // who requested and downloaded them stay. Watermarked inspection copies older than a day go too.
  let removed = 0;
  const { data: expired } = await svc.from("export_jobs").select("id, file_path").eq("status", "done")
    .not("file_path", "is", null).lt("expires_at", new Date().toISOString()).limit(500);
  for (const j of expired ?? []) {
    // Fix 11: a package can have several parts; every part file goes, and each part row is stamped removed.
    const { data: parts } = await svc.from("export_job_parts").select("id, file_path").eq("job_id", j.id).is("removed_at", null);
    const paths = [...new Set([j.file_path as string, ...(parts ?? []).map((p) => p.file_path as string)])];
    const { error: rErr } = await svc.storage.from("exports").remove(paths);
    if (!rErr) {
      for (const p of parts ?? []) await svc.from("export_job_parts").update({ removed_at: new Date().toISOString() }).eq("id", p.id);
      await svc.from("export_jobs").update({ file_path: null }).eq("id", j.id);
      removed++;
    }
  }
  const { data: sessions } = await svc.storage.from("exports").list("inspection", { limit: 1000 });
  for (const folder of sessions ?? []) {
    const { data: copies } = await svc.storage.from("exports").list(`inspection/${folder.name}`, { limit: 1000 });
    const old = (copies ?? []).filter((c) => c.created_at && Date.parse(c.created_at) < Date.now() - 86400000).map((c) => `inspection/${folder.name}/${c.name}`);
    if (old.length) await svc.storage.from("exports").remove(old);
  }
  // Full-text index backfill (NAV-07): documents filed without an index, or whose file changed.
  const indexed = await backfillTextIndex(200).catch(() => 0);
  // ISF page text for Ask Trinity (Part 67): sites that switched it on, files not indexed yet.
  const isfIndexed = await backfillIsfText(100).catch(() => 0);
  // Derived files (DI-04): PDF renditions of images and Office files filed without one.
  const derived = await backfillRenditions(50).catch(() => 0);
  // Scheduled integrity re-check of stored files (DI-07).
  const integrity = await recheckFiles(200).catch(() => ({ checked: 0, failed: 0 }));
  // Overdue tasks are notified once (WFL-07).
  const overdue = await notifyOverdueTasks(200).catch(() => ({ tasks: 0, notices: 0 }));
  return NextResponse.json({ studies: ok, failed: failed.length, exports_removed: removed, text_indexed: indexed, isf_text_indexed: isfIndexed, derived, integrity, overdue });
}
