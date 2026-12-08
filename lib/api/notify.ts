// In-app notifications and overdue-task notices (Part 27, PLT-03 / WFL-07, D97–D98). Notices are written by the server
// only, to people who may read the record they mention (AZB-03).
import { emailLayout, escapeHtml, sendEmail } from "../email";
import { serviceClient } from "./service";

type Notice = { org_id: string; user_id: string; kind: "task_overdue" | "export_ready" | "export_failed" | "account_locked" | "release" | "signature_request" | "signature_update"; title: string; body?: string | null;
  study_id?: string | null; document_id?: string | null; task_id?: string | null; panel?: string | null };

export async function notify(rows: Notice[]) {
  if (!rows.length) return;
  const { error } = await serviceClient().from("user_notifications").insert(rows);
  if (error) throw new Error(`Could not record the notification: ${error.message}`);
}

const TASK_LABEL: Record<string, string> = { collaboration: "Collaboration", inbound_qc: "Inbound QC", post_approval_qc: "Post-Approval QC" };

/**
 * Daily (WFL-07): every open task past its due date that has not been notified yet. Each person who can work it and
 * can see its document gets one email and one in-app notice; the task is then marked notified.
 */
export async function notifyOverdueTasks(limit = 200): Promise<{ tasks: number; notices: number }> {
  const svc = serviceClient();
  const { data: tasks } = await svc.from("document_tasks").select("id, org_id, study_id, document_id, task_type, due_at")
    .eq("status", "open").lt("due_at", new Date().toISOString()).is("overdue_notified_at", null).order("due_at").limit(limit);
  let notices = 0;
  for (const t of tasks ?? []) {
    const [{ data: people }, { data: doc }] = await Promise.all([
      svc.rpc("task_overdue_recipients", { p_task: t.id }),
      svc.from("documents").select("custom_file_name, artifact_name, document_number, study_id").eq("id", t.document_id).maybeSingle(),
    ]);
    const title = (doc?.custom_file_name || "").trim() || doc?.artifact_name || "a document";
    const step = TASK_LABEL[t.task_type] ?? t.task_type;
    const due = new Date(t.due_at).toISOString().slice(0, 10);
    const recipients = (people ?? []) as { user_id: string; email: string; name: string }[];
    for (const p of recipients) {
      await sendEmail(p.email, `Overdue ${step} task: ${title}`, emailLayout(`Overdue ${step} task`,
        `<p style="color:#374151;font-size:14px">Hello ${escapeHtml(p.name)},</p>
         <p style="color:#374151;font-size:14px">The ${escapeHtml(step)} task for <strong>${escapeHtml(title)}</strong>${doc?.document_number ? ` (${escapeHtml(doc.document_number)})` : ""}
         in study ${escapeHtml(doc?.study_id ?? "")} was due on ${due}. Open Study Tasks in TMF360 to complete it.</p>`)).catch(() => undefined);
    }
    await notify(recipients.map((p) => ({ org_id: t.org_id, user_id: p.user_id, kind: "task_overdue" as const, title: `Overdue ${step}: ${title}`,
      body: `Due ${due} in study ${doc?.study_id ?? ""}`, study_id: t.study_id, document_id: t.document_id, task_id: t.id, panel: "tasks" })));
    notices += recipients.length;
    await svc.from("document_tasks").update({ overdue_notified_at: new Date().toISOString() }).eq("id", t.id);
  }
  return { tasks: (tasks ?? []).length, notices };
}
