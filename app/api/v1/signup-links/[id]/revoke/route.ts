import { requirePlatformAdmin } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle } from "@/lib/api/http";
import { revokeLink } from "@/lib/api/signupLinks";

// Platform admins only: stops an unused TMF360 sign-up link from working. The database stamps the time.
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user } = await requirePlatformAdmin(req);
  return revokeLink("tmf360", idParam((await params).id), user.email ?? user.id);
});
