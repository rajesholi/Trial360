import { z } from "zod";
import { alertAdmins } from "@/lib/api/adminAlerts";
import { ApiError, handle, parseBody } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";
import { linkOrigin } from "@/lib/siteUrl";

// Public: the "Talk to sales" form on /contact.html. Saved on the server (status New, time from the database) and the
// platform admins get an email. Not a demo booking: stored in sales_inquiries, never in demo_requests (Rule 3).
// Abuse limits without storing IP addresses: a hidden "website" field (people leave it empty), at most 3 messages
// per email per day, and at most 30 messages per hour in total.
const text = (max: number) => z.string().trim().max(max);
const schema = z.object({
  full_name: text(200).min(1, "Enter your name"),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(320),
  company: text(300).default(""),
  subject: text(200).min(1, "Enter a subject"),
  message: text(5000).min(1, "Enter a message"),
  website: z.string().max(500).optional(), // honeypot
});

const tooMany = () => new ApiError("rate_limited", "Too many messages. Please try again later.");

export const POST = handle(async (req: Request) => {
  const body = await parseBody(req, schema);
  // Bots fill every field; answer as if it worked and store nothing.
  if (body.website) return Response.json({ ok: true }, { status: 201 });

  const svc = serviceClient();
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
  const [perEmail, perHour] = await Promise.all([
    svc.from("sales_inquiries").select("id", { count: "exact", head: true }).ilike("email", body.email).gte("created_at", dayAgo),
    svc.from("sales_inquiries").select("id", { count: "exact", head: true }).gte("created_at", hourAgo),
  ]);
  if (perEmail.error || perHour.error) throw new Error((perEmail.error ?? perHour.error)!.message);
  if ((perEmail.count ?? 0) >= 3 || (perHour.count ?? 0) >= 30) throw tooMany();

  const { data, error } = await svc.from("sales_inquiries").insert([{
    full_name: body.full_name,
    email: body.email,
    company: body.company || null,
    subject: body.subject,
    message: body.message,
  }]).select("id").single();
  if (error) throw new Error(error.message);

  await alertAdmins(
    `New sales message: ${body.subject}`,
    "Someone sent a message from the Talk to sales page.",
    [["Name", body.full_name], ["Email", body.email], ["Company", body.company], ["Subject", body.subject],
      ["Message", body.message]],
    { path: "/admin", label: "Open the admin portal" },
    linkOrigin(req),
  );
  return Response.json({ ok: true, id: data.id }, { status: 201 });
});
