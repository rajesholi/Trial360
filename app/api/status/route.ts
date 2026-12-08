import { serviceClient } from "@/lib/api/service";

export const dynamic = "force-dynamic";

// Part 32d (D138): public health check for the external uptime monitor behind the status page. Says only whether the
// application and its database answer: no data, no version, no error detail.
export async function GET() {
  const started = Date.now();
  let database = false;
  try {
    const { error } = await serviceClient().from("organizations").select("id").limit(1);
    database = !error;
  } catch {
    database = false;
  }
  return Response.json(
    { status: database ? "ok" : "degraded", database: database ? "ok" : "unavailable", checked_ms: Date.now() - started },
    { status: database ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
