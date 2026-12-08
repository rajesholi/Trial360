"use client";
import { SignupFlow, type SignupConfig } from "./SignupFlow";

// TMF360 sign-up, invite only (Admin → Signup Links). Account is created by POST /api/v1/signup, then /setup.
const TMF360: SignupConfig = {
  product: "TMF360",
  brand: ["TMF", "360"],
  checkRpc: "check_signup_token",
  nameField: "org_name",
  apiPath: "/signup",
  nextHref: "/setup", nextLabel: "organisation setup",
  loginHref: "/platform", requestHref: "/book-demo",
  headline: "Your trial master file, inspection-ready from day one.",
  steps: [
    { title: "Create your account", text: "Your name, work email and password." },
    { title: "Set up your organisation", text: "Products, regions and how your TMF is run." },
    { title: "Add your first study", text: "The TMF structure is built for you." },
  ],
};

export default function SignupPage() {
  return <SignupFlow config={TMF360} />;
}
