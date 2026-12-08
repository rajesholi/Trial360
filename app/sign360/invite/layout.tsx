import type { Metadata } from "next";

export const metadata: Metadata = { title: "Choose your password | Sign360", robots: { index: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
