"use client";
import { SignupFlow, type SignupConfig } from "../../signup/SignupFlow";

// Site360 sign-up, invite only (/site360/admin → Signup Links). Account is created by POST /api/v1/site360/signup,
// then /site360/setup creates the site and first study. Uses its own link table (site360_signup_tokens).
const SITE360: SignupConfig = {
  product: "Site360",
  brand: ["Site", "360"],
  checkRpc: "check_site360_signup_token",
  nameField: "site_name",
  apiPath: "/site360/signup",
  nextHref: "/site360/setup", nextLabel: "site setup",
  loginHref: "/site360/login", requestHref: "/site360/book-demo",
  headline: "Run your research site from one place.",
  steps: [
    { title: "Create your account", text: "Your name, work email and password." },
    { title: "Set up your site", text: "Site details, team and how you work." },
    { title: "Add your first study", text: "Your Investigator Site File is ready to use." },
  ],
};

export default function Site360SignupPage() {
  return <SignupFlow config={SITE360} />;
}
