// The one public address of Trial360 OS. Production is also reachable at Vercel's own alias; links we send
// (sign-up links, emails) always use the public address, and next.config.ts redirects page visits on the alias.
export const SITE_URL = "https://www.trial360os.com";
export const VERCEL_PRODUCTION_HOST = "tmf360-gliv.vercel.app";

/** Origin for links made from a request: the public address in production, the request's own elsewhere (localhost, previews). */
export function linkOrigin(req: Request): string {
  const url = new URL(req.url);
  return url.host === VERCEL_PRODUCTION_HOST || url.host.endsWith("trial360os.com") ? SITE_URL : url.origin;
}
