import { NextRequest, NextResponse } from "next/server";
import { serviceClient } from "@/lib/api/service";
import { sendPendingAlertEmails } from "@/lib/p360/alertMail";
import { sendDueReminders } from "@/lib/p360/reminderMail";

// Part 50: escalates unacknowledged Participant360 safety alerts and sends pending alert emails. Called every 15
// minutes by the database scheduler (pg_net) and daily by Vercel as a backstop. Bearer CRON_SECRET, fails closed.
async function run(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { data: escalated, error } = await serviceClient().rpc("p360_escalate_alerts");
  if (error) console.error("Alert escalation failed:", error.message);
  const mail = await sendPendingAlertEmails(200);
  // Part 52: participant reminders share this timer. The database queues them (pg_cron); this sends the due ones.
  const { error: queueError } = await serviceClient().rpc("p360_queue_reminders");
  if (queueError) console.error("Reminder queue failed:", queueError.message);
  const reminders = await sendDueReminders(300);
  return NextResponse.json({ ok: true, escalated: escalated ?? 0, ...mail, reminders });
}

export const GET = run;
export const POST = run;
