import type { Metadata } from "next";
import Shell from "../../Shell";

export const metadata: Metadata = { title: "Sign360 | Signature request", robots: { index: false } };

// Deep link from the e-mails: one request (Part 37b).
export default async function Sign360RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Shell openId={/^[0-9a-f-]{36}$/i.test(id) ? id : null} />;
}
