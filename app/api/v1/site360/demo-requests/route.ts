import { z } from "zod";
import { alertAdmins } from "@/lib/api/adminAlerts";
import { ApiError, handle, parseBody } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";
import { linkOrigin } from "@/lib/siteUrl";

// Public (Part 43 F): the Site360 "Book a demo" form, saved on the server into site360_demo_requests (Rule 3) with
// status Pending, and the team is emailed. Same abuse limits as TMF360's form: a hidden "website" field, at most
// 3 requests per email per day and 30 per hour in total; no IP addresses stored.
const text = (max: number) => z.string().trim().max(max);
const schema = z.object({
  name: text(200).min(1, "Enter your name"),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(320),
  site_name: text(300).min(1, "Enter your site name"),
  role: text(100).default(""),
  country: text(100).default(""),
  studies_count: text(50).default(""),
  message: text(5000).default(""),
  selected_date: text(40).min(1, "Pick a date"),
  selected_time: text(40).min(1, "Pick a time"),
  website: z.string().max(500).optional(), // honeypot
});

export const POST = handle(async (req: Request) => {
  const body = await parseBody(req, schema);
  if (body.website) return Response.json({ ok: true }, { status: 201 });

  const svc = serviceClient();
  const [perEmail, perHour] = await Promise.all([
    svc.from("site360_demo_requests").select("id", { count: "exact", head: true }).ilike("email", body.email)
      .gte("created_at", new Date(Date.now() - 86_400_000).toISOString()),
    svc.from("site360_demo_requests").select("id", { count: "exact", head: true })
      .gte("created_at", new Date(Date.now() - 3_600_000).toISOString()),
  ]);
  if (perEmail.error || perHour.error) throw new Error((perEmail.error ?? perHour.error)!.message);
  if ((perEmail.count ?? 0) >= 3 || (perHour.count ?? 0) >= 30) {
    throw new ApiError("rate_limited", "Too many demo requests. Please try again later or email us.");
  }

  const { website: _ignored, ...row } = body; // eslint-disable-line @typescript-eslint/no-unused-vars
  const { data, error } = await svc.from("site360_demo_requests").insert([{ ...row, status: "Pending" }]).select("id").single();
  if (error) throw new Error(error.message);

  await alertAdmins(
    `New Site360 demo request: ${body.name}`,
    "Someone booked a Site360 demo.",
    [["Name", body.name], ["Email", body.email], ["Site", body.site_name], ["Role", body.role], ["Country", body.country],
      ["Studies at site", body.studies_count], ["Requested", `${body.selected_date} at ${body.selected_time} CST`], ["Message", body.message]],
    { path: "/site360/admin", label: "Open Site360 Demo Requests" },
    linkOrigin(req),
  );
  return Response.json({ ok: true, id: data.id }, { status: 201 });
});
