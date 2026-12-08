import { z } from "zod";
import { alertAdmins } from "@/lib/api/adminAlerts";
import { ApiError, handle, parseBody } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";
import { linkOrigin } from "@/lib/siteUrl";

// Public (Part 43 E): the TMF360 "Book a demo" form. Saved on the server (status always Pending, time from the
// database) and the platform admins get an email. Replaces the browser's direct insert into demo_requests.
// Abuse limits without storing IP addresses: a hidden "website" field (people leave it empty), at most 3 requests
// per email per day, and at most 30 requests per hour in total.
const text = (max: number) => z.string().trim().max(max);
const schema = z.object({
  full_name: text(200).min(1, "Enter your name"),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(320),
  organisation: text(300).min(1, "Enter your organisation"),
  role: text(100).default(""),
  trial_phase: text(100).default(""),
  team_size: text(50).default(""),
  message: text(5000).default(""),
  selected_date: text(40).min(1, "Pick a date"),
  selected_time: text(40).min(1, "Pick a time"),
  website: z.string().max(500).optional(), // honeypot
});

const tooMany = () => new ApiError("rate_limited", "Too many demo requests. Please try again later or email us.");

export const POST = handle(async (req: Request) => {
  const body = await parseBody(req, schema);
  // Bots fill every field; answer as if it worked and store nothing.
  if (body.website) return Response.json({ ok: true }, { status: 201 });

  const svc = serviceClient();
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
  const [perEmail, perHour] = await Promise.all([
    svc.from("demo_requests").select("id", { count: "exact", head: true }).ilike("email", body.email).gte("created_at", dayAgo),
    svc.from("demo_requests").select("id", { count: "exact", head: true }).gte("created_at", hourAgo),
  ]);
  if (perEmail.error || perHour.error) throw new Error((perEmail.error ?? perHour.error)!.message);
  if ((perEmail.count ?? 0) >= 3 || (perHour.count ?? 0) >= 30) throw tooMany();

  const { website: _ignored, ...row } = body; // eslint-disable-line @typescript-eslint/no-unused-vars
  const { data, error } = await svc.from("demo_requests").insert([{ ...row, status: "Pending" }]).select("id").single();
  if (error) throw new Error(error.message);

  await alertAdmins(
    `New demo request: ${body.full_name}`,
    "Someone booked a TMF360 demo.",
    [["Name", body.full_name], ["Email", body.email], ["Organisation", body.organisation], ["Role", body.role],
      ["Trial phase", body.trial_phase], ["Team size", body.team_size], ["Requested", `${body.selected_date} at ${body.selected_time} CST`],
      ["Message", body.message]],
    { path: "/admin", label: "Open Demo Requests" },
    linkOrigin(req),
  );
  return Response.json({ ok: true, id: data.id }, { status: 201 });
});
