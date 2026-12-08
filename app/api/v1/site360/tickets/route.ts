import { z } from "zod";
import { alertAdmins } from "@/lib/api/adminAlerts";
import { requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { linkOrigin } from "@/lib/siteUrl";

// Part 62d (D213): a Site360 user raises a support ticket for their site. The database function sets the
// organisation, site, person, time and status (Rule 10); the support inbox is emailed (an email failure never fails
// the ticket). Site users read their own tickets through RLS; replies and status are the admin routes' job.
const schema = z.object({
  title: z.string().trim().min(3, "Enter a subject (at least 3 characters)").max(200),
  description: z.string().trim().min(10, "Describe the problem (at least 10 characters)").max(5000),
  priority: z.enum(["Low", "Medium", "High"]),
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("site360_create_ticket", {
    p_title: body.title, p_description: body.description, p_priority: body.priority,
  });
  if (error) throw site360DbError(error);

  await alertAdmins(
    `New Site360 support ticket (${body.priority}): ${body.title}`,
    "A Site360 user raised a support ticket.",
    [["From", data?.created_by_email], ["Priority", body.priority], ["Subject", body.title], ["Description", body.description]],
    { path: "/site360/admin", label: "Open Site360 Support Tickets" },
    linkOrigin(req),
  );
  return Response.json(data, { status: 201 });
});
