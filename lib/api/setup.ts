// First-run setup after an invite-only sign-up. TMF360 (/setup) creates the organisation; Site360 (/site360/setup)
// creates the site organisation with its first study. Each is one database function (create_organisation,
// create_site360_workspace) that checks the account came from that product's sign-up link and runs only once.
import { z } from "zod";
import { requireAccount } from "./auth";
import { dbError } from "./db";
import { conflict, forbidden, parseBody } from "./http";
import { alertAdmins } from "./adminAlerts";
import { linkOrigin } from "../siteUrl";

export type SetupProduct = "tmf360" | "site360";

export const ORG_TYPES = ["Sponsor", "CRO", "Biotech", "Pharmaceutical", "Medical Device Manufacturer", "Academic Institution"] as const;
export const RETENTION_TRIGGERS = ["study_closeout", "marketing_authorisation"] as const;
export const PHASES = ["Phase I", "Phase II", "Phase III", "Phase IV", "Observational", "Device feasibility", "Device pivotal"] as const;

const name = (what: string) => z.string().trim().min(2, `Enter the ${what}`).max(200);
const optional = (max: number) => z.string().trim().max(max).default("");

export const orgSchema = z.object({
  name: name("organisation name"),
  type: z.enum(ORG_TYPES, { message: "Choose an organisation type" }),
  country: z.string().trim().min(1, "Choose a country"),
  full_name: z.string().trim().min(1, "Enter your full name").max(200),
  retention_years: z.number().int().min(1, "At least 1 year").max(100, "At most 100 years"),
  retention_trigger: z.enum(RETENTION_TRIGGERS),
}).strict();

export const siteSchema = z.object({
  site_name: name("site name"),
  site_code: optional(30),
  country: z.string().trim().min(1, "Choose a country"),
  city: optional(200),
  pi_name: z.string().trim().min(1, "Enter the principal investigator").max(200),
  pi_email: z.string().trim().toLowerCase().email("Enter a valid email").or(z.literal("")).default(""),
  full_name: z.string().trim().min(1, "Enter your full name").max(200),
  study_code: z.string().trim().min(1, "Enter the study ID").max(50),
  protocol: optional(500),
  phase: z.enum(PHASES),
  sponsor: optional(200),
}).strict();

type Context = { product: SetupProduct | null; invited_name: string | null; has_role: boolean };

async function loadContext(req: Request) {
  const ctx = await requireAccount(req);
  const { data, error } = await ctx.db.rpc("setup_context");
  if (error) throw dbError(error);
  const row = (data as Context[] | null)?.[0] ?? { product: null, invited_name: null, has_role: false };
  return { ctx, row };
}

/** What the setup page shows: ready (with prefill and the country list), already set up, or not allowed. */
export async function getSetup(req: Request, product: SetupProduct): Promise<Response> {
  const { ctx, row } = await loadContext(req);
  const state = row.has_role ? "done" : row.product === product ? "ready" : "no_link";
  const { data: countries, error } = await ctx.db.from("countries").select("code, name").order("name");
  if (error) throw dbError(error);
  return Response.json({
    state,
    email: ctx.user.email ?? "",
    full_name: (ctx.user.user_metadata?.full_name as string | undefined) ?? "",
    invited_name: row.invited_name,
    countries: state === "ready" ? countries : [],
  });
}

async function guard(req: Request, product: SetupProduct) {
  const { ctx, row } = await loadContext(req);
  if (row.has_role) throw conflict("Your account already belongs to an organisation.");
  if (row.product !== product) {
    throw forbidden(product === "tmf360"
      ? "Organisation setup needs a TMF360 sign-up link. Ask the person who invited you for one."
      : "Site setup needs a Site360 sign-up link. Ask the person who invited you for one.");
  }
  return ctx;
}

export async function createOrganisation(req: Request): Promise<Response> {
  const ctx = await guard(req, "tmf360");
  const b = await parseBody(req, orgSchema);
  const { data, error } = await ctx.db.rpc("create_organisation", {
    p_name: b.name, p_type: b.type, p_country: b.country, p_full_name: b.full_name,
    p_retention_years: b.retention_years, p_retention_trigger: b.retention_trigger,
  });
  if (error) throw dbError(error);
  // Part 43 E: tell the team (never fails the setup).
  await alertAdmins(
    `New TMF360 organisation: ${b.name}`,
    "A new client finished setting up their organisation.",
    [["Organisation", b.name], ["Type", b.type], ["Country", b.country], ["Set up by", `${b.full_name} (${ctx.user.email ?? ""})`]],
    { path: `/admin/clients/${data as string}`, label: "Open the client page" },
    linkOrigin(req),
  );
  return Response.json({ org_id: data as string }, { status: 201 });
}

export async function createSiteWorkspace(req: Request): Promise<Response> {
  const ctx = await guard(req, "site360");
  const b = await parseBody(req, siteSchema);
  const { data, error } = await ctx.db.rpc("create_site360_workspace", {
    p_site_name: b.site_name, p_site_code: b.site_code, p_country: b.country, p_city: b.city,
    p_pi_name: b.pi_name, p_pi_email: b.pi_email, p_full_name: b.full_name,
    p_study_code: b.study_code, p_protocol: b.protocol, p_phase: b.phase, p_sponsor: b.sponsor,
  });
  if (error) throw dbError(error);
  await alertAdmins(
    `New Site360 workspace: ${b.site_name}`,
    "A new site finished setting up its Site360 workspace.",
    [["Site", b.site_name], ["Site code", b.site_code], ["Country", b.country], ["City", b.city], ["First study", `${b.study_code} (${b.phase ?? ""})`],
      ["Set up by", `${b.full_name} (${ctx.user.email ?? ""})`]],
    { path: "/site360/admin", label: "Open the Site360 Admin Portal" },
    linkOrigin(req),
  );
  return Response.json(data, { status: 201 });
}
