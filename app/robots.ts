// Part 38 (D5): public pages are indexed; the API, the TMF360 app, admin portals and the blog editor are not.
import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/blogPublic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/platform", "/admin", "/inspect", "/setup", "/signup", "/blog/write"] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
