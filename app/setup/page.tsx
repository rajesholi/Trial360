"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { apiFetch, ApiClientError } from "../../lib/api/client";
import { Alert, Buttons, C, card, Choices, Field, grid2, Heading, NextLine, Notice, SelectInput, SetupShell, TextInput, type SetupStep } from "./SetupShell";

// TMF360 organisation setup, right after an invite-only sign-up (/signup). Saved by POST /api/v1/setup, which calls
// create_organisation(): the organisation, you as System Administrator and the default retention policy, audited.
// Every question here changes something in TMF360; studies are created next, inside TMF360.
type Load = "loading" | "ready" | "no_link" | "error";
type OrgType = "Sponsor" | "CRO" | "Biotech" | "Pharmaceutical" | "Medical Device Manufacturer" | "Academic Institution";
type Trigger = "study_closeout" | "marketing_authorisation";
type Field1 = "name" | "type" | "country" | "full_name";
type SetupInfo = { state: "ready" | "done" | "no_link"; email: string; full_name: string; invited_name: string | null; countries: { code: string; name: string }[] };

const STEPS: SetupStep[] = [
  { title: "Your organisation", text: "Name, type and country." },
  { title: "Records retention", text: "How long trial records are kept." },
  { title: "Your first study", text: "The TMF structure is built for you.", later: true },
];
const ORG_TYPES: { value: OrgType; label: string }[] = [
  { value: "Sponsor", label: "Sponsor" }, { value: "CRO", label: "CRO" }, { value: "Biotech", label: "Biotech" },
  { value: "Pharmaceutical", label: "Pharmaceutical" }, { value: "Medical Device Manufacturer", label: "Medical device manufacturer" },
  { value: "Academic Institution", label: "Academic institution" },
];
const TRIGGERS: { value: Trigger; label: string; text: string }[] = [
  { value: "study_closeout", label: "Study close-out", text: "The clock starts when a study is closed in TMF360." },
  { value: "marketing_authorisation", label: "Marketing authorisation", text: "The clock starts on the product's approval date, entered per study." },
];

export default function SetupPage() {
  const router = useRouter();
  const [load, setLoad] = useState<Load>("loading");
  const [info, setInfo] = useState<SetupInfo | null>(null);
  const [step, setStep] = useState(1);

  const [name, setName] = useState("");
  const [type, setType] = useState<OrgType | "">("");
  const [country, setCountry] = useState("");
  const [fullName, setFullName] = useState("");
  const [years, setYears] = useState("25");
  const [trigger, setTrigger] = useState<Trigger>("study_closeout");

  const [touched, setTouched] = useState<Partial<Record<Field1, boolean>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function loadSetup() {
    setLoad("loading");
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { router.replace("/platform"); return; }
    try {
      const r = await apiFetch<SetupInfo>("/setup");
      if (r.state === "done") { router.replace("/platform"); return; }
      setInfo(r);
      setName((v) => v || r.invited_name || "");
      setFullName((v) => v || r.full_name);
      setLoad(r.state === "ready" ? "ready" : "no_link");
    } catch {
      setLoad("error");
    }
  }
  useEffect(() => { loadSetup(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/platform");
  }

  const errors1: Partial<Record<Field1, string>> = {
    name: name.trim().length >= 2 ? undefined : "Enter the organisation name.",
    type: type ? undefined : "Choose the organisation type.",
    country: country ? undefined : "Choose a country.",
    full_name: fullName.trim() ? undefined : "Enter your full name.",
  };
  const valid1 = Object.values(errors1).every((e) => !e);
  const yearsNum = Number(years);
  const yearsError = /^\d+$/.test(years) && yearsNum >= 1 && yearsNum <= 100 ? undefined : "Enter a whole number of years from 1 to 100.";
  const show = (f: Field1) => (touched[f] ? errors1[f] : undefined);

  async function submit() {
    setFormError(null);
    if (step === 1) {
      setTouched({ name: true, type: true, country: true, full_name: true });
      if (valid1) setStep(2);
      return;
    }
    if (yearsError || saving) return;
    setSaving(true);
    try {
      await apiFetch("/setup", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), type, country, full_name: fullName.trim(), retention_years: yearsNum, retention_trigger: trigger }),
      });
      router.replace("/platform");
    } catch (e) {
      setSaving(false);
      if (e instanceof ApiClientError) {
        if (e.code === "conflict") { router.replace("/platform"); return; }
        if (e.code === "forbidden") { setLoad("no_link"); return; }
        setFormError(e.message);
        return;
      }
      setFormError("We could not reach TMF360. Check your connection and try again.");
    }
  }

  const shell = (children: ReactNode, withSteps = true) => (
    <SetupShell product="TMF360" email={info?.email} onSignOut={signOut} steps={withSteps ? STEPS : undefined} step={step}>{children}</SetupShell>
  );

  if (load === "loading") return shell(
    <div role="status" style={{ ...card, display: "flex", alignItems: "center", justifyContent: "center", gap: "10px", color: C.muted, fontSize: "13.5px" }}>
      <i className="ti ti-loader-2" style={{ fontSize: "18px" }} aria-hidden /> Loading your setup…
    </div>, false);
  if (load === "error") return shell(
    <Notice icon="ti-cloud-off" tone="red" title="Setup didn't load" text="We could not reach TMF360. Check your connection and try again."
      action={{ label: "Try again", onClick: loadSetup }} />, false);
  if (load === "no_link") return shell(
    <Notice icon="ti-link-off" tone="amber" title="This account can't set up an organisation"
      text="Organisation setup is for accounts made with a TMF360 sign-up link. If you were invited to an existing organisation, use the link in your invitation email instead."
      action={{ label: "Request access", href: "/book-demo" }} />, false);

  return shell(
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(); }} style={card}>
      {formError && <Alert text={formError} />}

      {step === 1 && (
        <>
          <Heading eyebrow="Step 1 of 2" title="Your organisation" text="This is the organisation that owns the trial master files in this workspace." />
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <Field id="name" label="Organisation name" required error={show("name")} hint="The legal name, as it should appear on reports and exports.">
              <TextInput id="name" value={name} onChange={setName} onBlur={() => setTouched((t) => ({ ...t, name: true }))} error={show("name")}
                hasHint placeholder="e.g. Trial360 OS" autoComplete="organization" maxLength={200} />
            </Field>
            <Choices name="type" label="Organisation type" value={type} onChange={(v) => { setType(v); setTouched((t) => ({ ...t, type: true })); }} options={ORG_TYPES} error={show("type")} />
            <div style={grid2}>
              <Field id="country" label="Country" required error={show("country")}>
                <SelectInput id="country" value={country} onChange={setCountry} onBlur={() => setTouched((t) => ({ ...t, country: true }))} error={show("country")}
                  placeholder="Choose a country" options={(info?.countries ?? []).map((c) => ({ value: c.name, label: c.name }))} />
              </Field>
              <Field id="full_name" label="Your full name" required error={show("full_name")} hint="Shown in the audit trail and on e-signatures.">
                <TextInput id="full_name" value={fullName} onChange={setFullName} onBlur={() => setTouched((t) => ({ ...t, full_name: true }))} error={show("full_name")}
                  hasHint placeholder="e.g. Jane Smith" autoComplete="name" maxLength={200} />
              </Field>
            </div>
          </div>
          <Buttons primary="Continue" disabled={!valid1} busy={false} busyLabel="" />
        </>
      )}

      {step === 2 && (
        <>
          <Heading eyebrow="Step 2 of 2" title="Records retention" text="Your organisation's default for how long trial records are kept. A study can have its own period, and you can change this later in Archive & retention." />
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <Field id="years" label="Keep records for (years)" required error={yearsError}
              hint="The EU Clinical Trials Regulation asks for at least 25 years after a trial ends. Check what applies to your studies.">
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {["15", "25"].map((y) => (
                  <button key={y} type="button" onClick={() => setYears(y)} aria-pressed={years === y}
                    style={{ padding: "10px 16px", borderRadius: "10px", border: `1px solid ${years === y ? C.brand : C.line2}`, background: years === y ? C.brandSoft : C.white, color: C.ink, fontSize: "13.5px", fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>{y} years</button>
                ))}
                <div style={{ flex: "0 0 120px" }}>
                  <TextInput id="years" value={years} onChange={(v) => setYears(v.replace(/\D/g, "").slice(0, 3))} error={yearsError} inputMode="numeric" placeholder="Other" />
                </div>
              </div>
            </Field>
            <Choices name="trigger" label="The period starts at" value={trigger} onChange={setTrigger} options={TRIGGERS} />
          </div>

          <div style={{ marginTop: "22px", borderTop: `1px solid ${C.line}`, paddingTop: "16px" }}>
            <div style={{ fontSize: "12px", fontWeight: 600, color: C.muted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: "10px" }}>Review</div>
            <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 16px", fontSize: "13.5px" }}>
              {[["Organisation", name.trim()], ["Type", ORG_TYPES.find((o) => o.value === type)?.label ?? ""], ["Country", country],
                ["Administrator", `${fullName.trim()} · ${info?.email ?? ""}`],
                ["Retention", `${yearsError ? "-" : `${yearsNum} years`} from ${TRIGGERS.find((t) => t.value === trigger)?.label.toLowerCase()}`]].map(([k, v]) => (
                <div key={k} style={{ display: "contents" }}>
                  <dt style={{ color: C.muted }}>{k}</dt>
                  <dd style={{ margin: 0, color: C.ink, fontWeight: 600, wordBreak: "break-word" }}>{v}</dd>
                </div>
              ))}
            </dl>
          </div>

          <NextLine>
            we create <strong>{name.trim()}</strong> with you as System Administrator and set its default retention. This is
            recorded in the audit trail. You then add your first study, and invite your team from Administration.
          </NextLine>
          <Buttons onBack={() => { setFormError(null); setStep(1); }} primary="Create organisation" disabled={!!yearsError} busy={saving} busyLabel="Creating organisation…" />
        </>
      )}
    </form>
  );
}
