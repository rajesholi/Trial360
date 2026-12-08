import type { Metadata } from "next";
import Shell from "./Shell";

export const metadata: Metadata = { title: "Sign360 | Signature requests", robots: { index: false } };

// Standalone Sign360 (Part 37b): the signature requests of the signed-in user.
export default function Sign360Page() {
  return <Shell openId={null} />;
}
