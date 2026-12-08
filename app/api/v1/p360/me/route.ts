import { requireAccount } from "@/lib/api/auth";
import { handle, notFound } from "@/lib/api/http";

// The signed-in participant's own record (replaces the browser's email lookup). 404 when this login is not a
// Participant360 participant. Part 47: closed, unanswered windows are marked missed first (server time), so the
// portal never shows a stale state between the 15-minute database runs.
export const GET = handle(async (req: Request) => {
  const ctx = await requireAccount(req);
  const { data, error } = await ctx.db.rpc("p360_me");
  if (error) throw new Error(`Participant lookup failed: ${error.message}`);
  if (!data) throw notFound("No participant account is linked to this login. Contact your study team.");
  const id = (data as { id?: string }).id;
  if (id) {
    const { error: closeErr } = await ctx.db.rpc("p360_close_windows", { p_participant: id });
    if (closeErr) throw new Error(`Closing missed windows failed: ${closeErr.message}`);
    // Part 48 (D16): last sync, for the site's "no sync in 8 days" flag. Never blocks the portal.
    const { error: touchErr } = await ctx.db.rpc("p360_touch");
    if (touchErr) console.error("Last-sync stamp failed:", touchErr.message);
  }
  return Response.json(data);
});
