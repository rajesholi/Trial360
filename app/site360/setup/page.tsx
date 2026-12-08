"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../../lib/supabase";
import { apiFetch, ApiClientError } from "../../../lib/api/client";
import { Alert, Buttons, C, card, Field, grid2, Heading, NextLine, Notice, SelectInput, SetupShell, TextInput, type SetupStep } from "../../setup/SetupShell";

// Site360 site setup, right after an invite-only sign-up (/site360/signup). Saved by POST /api/v1/site360/setup,
// which calls create_site360_workspace(): the site organisation, you as Site Coordinator, the site, its first study
// and your site membership, in one step with database dates. Shares only the look with TMF360's /setup.
type Load = "loading" | "ready" | "no_link" | "error";
type F1 = "site_name" | "country" | "pi_name" | "pi_email" | "full_name";
type SetupInfo = { state: "ready" | "done" | "no_link"; email: string; full_name: string; invited_name: string | null; countries: { code: string; name: string }[] };

const STEPS: SetupStep[] = [
  { title: "Your site", text: "Name, location and principal investigator." },
  { title: "First study", text: "The study this site runs." },
];
const PHASES = ["Phase I", "Phase II", "Phase III", "Phase IV", "Observational", "Device feasibility", "Device pivotal"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Site360SetupPage() {
  const router = useRouter();
  const [load, setLoad] = useState<Load>("loading");
  const [info, setInfo] = useState<SetupInfo | null>(null);
  const [step, setStep] = useState(1);

  const [siteName, setSiteName] = useState("");
  const [siteCode, setSiteCode] = useState("");
  const [country, setCountry] = useState("");
  const [city, setCity] = useState("");
  const [piName, setPiName] = useState("");
  const [piEmail, setPiEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [studyCode, setStudyCode] = useState("");
  const [protocol, setProtocol] = useState("");
  const [phase, setPhase] = useState("Phase II");
  const [sponsor, setSponsor] = useState("");

  const [touched, setTouched] = useState<Partial<Record<F1 | "study_code", boolean>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function loadSetup() {
    setLoad("loading");
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { router.replace("/site360/login"); return; }
    try {
      const r = await apiFetch<SetupInfo>("/site360/setup");
      if (r.state === "done") { router.replace("/site360"); return; }
      setInfo(r);
      setSiteName((v) => v || r.invited_name || "");
      setFullName((v) => v || r.full_name);
      setLoad(r.state === "ready" ? "ready" : "no_link");
    } catch {
      setLoad("error");
    }
  }
  useEffect(() => { loadSetup(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/site360/login");
  }

  const errors1: Partial<Record<F1, string>> = {
    site_name: siteName.trim().length >= 2 ? undefined : "Enter the site name.",
    country: country ? undefined : "Choose a country.",
    pi_name: piName.trim() ? undefined : "Enter the principal investigator.",
    pi_email: !piEmail.trim() || EMAIL.test(piEmail.trim()) ? undefined : "Enter a valid email, or leave it empty.",
    full_name: fullName.trim() ? undefined : "Enter your full name.",
  };
  const valid1 = Object.values(errors1).every((e) => !e);
  const studyError = studyCode.trim() ? undefined : "Enter the study ID.";
  const show = (f: F1) => (touched[f] ? errors1[f] : undefined);
  const blur = (f: F1 | "study_code") => () => setTouched((t) => ({ ...t, [f]: true }));

  async function submit() {
    setFormError(null);
    if (step === 1) { if (valid1) setStep(2); return; }
    if (studyError || saving) return;
    setSaving(true);
    try {
      await apiFetch("/site360/setup", {
        method: "POST",
        body: JSON.stringify({
          site_name: siteName.trim(), site_code: siteCode.trim(), country, city: city.trim(), pi_name: piName.trim(), pi_email: piEmail.trim(),
          full_name: fullName.trim(), study_code: studyCode.trim(), protocol: protocol.trim(), phase, sponsor: sponsor.trim(),
        }),
      });
      router.replace("/site360");
    } catch (e) {
      setSaving(false);
      if (e instanceof ApiClientError) {
        if (e.code === "conflict") { router.replace("/site360"); return; }
        if (e.code === "forbidden") { setLoad("no_link"); return; }
        setFormError(e.message);
        return;
      }
      setFormError("We could not reach Site360. Check your connection and try again.");
    }
  }

  const shell = (children: ReactNode, withSteps = true) => (
    <SetupShell product="Site360" email={info?.email} onSignOut={signOut} steps={withSteps ? STEPS : undefined} step={step}>{children}</SetupShell>
  );

  if (load === "loading") return shell(
    <div role="status" style={{ ...card, display: "flex", alignItems: "center", justifyContent: "center", gap: "10px", color: C.muted, fontSize: "13.5px" }}>
      <i className="ti ti-loader-2" style={{ fontSize: "18px" }} aria-hidden /> Loading your setup…
    </div>, false);
  if (load === "error") return shell(
    <Notice icon="ti-cloud-off" tone="red" title="Setup didn't load" text="We could not reach Site360. Check your connection and try again."
      action={{ label: "Try again", onClick: loadSetup }} />, false);
  if (load === "no_link") return shell(
    <Notice icon="ti-link-off" tone="amber" title="This account can't set up a site"
      text="Site setup is for accounts made with a Site360 sign-up link. If you were invited to an existing site, use the link in your invitation email instead."
      action={{ label: "Request access", href: "/site360/book-demo" }} />, false);

  return shell(
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(); }} style={card}>
      {formError && <Alert text={formError} />}

      {step === 1 && (
        <>
          <Heading eyebrow="Step 1 of 2" title="Your site" text="The research site that will run studies in Site360." />
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div style={grid2}>
              <Field id="site_name" label="Site name" required error={show("site_name")}>
                <TextInput id="site_name" value={siteName} onChange={setSiteName} onBlur={blur("site_name")} error={show("site_name")} placeholder="e.g. Trial360 Research Site" autoComplete="organization" maxLength={200} />
              </Field>
              <Field id="site_code" label="Site code" hint="A short code, e.g. T360-001.">
                <TextInput id="site_code" value={siteCode} onChange={(v) => setSiteCode(v.toUpperCase())} hasHint placeholder="e.g. T360-001" maxLength={30} />
              </Field>
              <Field id="country" label="Country" required error={show("country")}>
                <SelectInput id="country" value={country} onChange={setCountry} onBlur={blur("country")} error={show("country")}
                  placeholder="Choose a country" options={(info?.countries ?? []).map((c) => ({ value: c.name, label: c.name }))} />
              </Field>
              <Field id="city" label="City">
                <TextInput id="city" value={city} onChange={setCity} placeholder="e.g. Minneapolis, MN" autoComplete="address-level2" maxLength={200} />
              </Field>
              <Field id="pi_name" label="Principal investigator" required error={show("pi_name")}>
                <TextInput id="pi_name" value={piName} onChange={setPiName} onBlur={blur("pi_name")} error={show("pi_name")} placeholder="e.g. Dr. Jane Smith" maxLength={200} />
              </Field>
              <Field id="pi_email" label="PI email" error={show("pi_email")}>
                <TextInput id="pi_email" value={piEmail} onChange={setPiEmail} onBlur={blur("pi_email")} error={show("pi_email")} type="email" inputMode="email" placeholder="pi@site.org" maxLength={200} />
              </Field>
            </div>
            <Field id="full_name" label="Your full name" required error={show("full_name")} hint="Shown on your site's records.">
              <TextInput id="full_name" value={fullName} onChange={setFullName} onBlur={blur("full_name")} error={show("full_name")} hasHint placeholder="e.g. Sam Lee" autoComplete="name" maxLength={200} />
            </Field>
          </div>
          <Buttons primary="Continue" disabled={!valid1} busy={false} busyLabel="" />
        </>
      )}

      {step === 2 && (
        <>
          <Heading eyebrow="Step 2 of 2" title="First study" text="The study this site runs. You can add more studies later in Site360." />
          <div style={grid2}>
            <Field id="study_code" label="Study ID" required error={touched.study_code ? studyError : undefined}>
              <TextInput id="study_code" value={studyCode} onChange={setStudyCode} onBlur={blur("study_code")} error={touched.study_code ? studyError : undefined} placeholder="e.g. T360-101" maxLength={50} />
            </Field>
            <Field id="phase" label="Phase" required>
              <SelectInput id="phase" value={phase} onChange={setPhase} options={PHASES.map((p) => ({ value: p, label: p }))} />
            </Field>
            <Field id="sponsor" label="Sponsor">
              <TextInput id="sponsor" value={sponsor} onChange={setSponsor} placeholder="Sponsor name" maxLength={200} />
            </Field>
            <Field id="protocol" label="Protocol title">
              <TextInput id="protocol" value={protocol} onChange={setProtocol} placeholder="e.g. A Phase II study of…" maxLength={500} />
            </Field>
          </div>
          <NextLine>
            we create <strong>{siteName.trim()}</strong> with you as Site Coordinator, add study <strong>{studyCode.trim() || "-"}</strong> to it,
            and open Site360. Dates are set by the server.
          </NextLine>
          <Buttons onBack={() => { setFormError(null); setStep(1); }} primary="Create site" disabled={!!studyError} busy={saving} busyLabel="Creating site…" />
        </>
      )}
    </form>
  );
}
