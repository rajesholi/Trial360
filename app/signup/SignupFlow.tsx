"use client";
import { useEffect, useState, Suspense, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { apiFetch, ApiClientError } from "../../lib/api/client";

// Invite-only sign-up screen, used by TMF360 (/signup) and Site360 (/site360/signup). A platform admin makes
// the link; this screen checks it, and the product's sign-up route (lib/api/signupLinks.ts) creates the account
// with the invited email and spends the link. Then the user is signed in and continues to the product's setup.
export type SignupConfig = {
  product: string;                  // "TMF360"
  brand: [string, string];          // ["TMF", "360"]: the wordmark, second part in orange
  checkRpc: string;                 // database function that checks one link
  nameField: "org_name" | "site_name";
  apiPath: string;                  // under /api/v1
  nextHref: string; nextLabel: string;
  loginHref: string; requestHref: string;
  headline: string;
  steps: { title: string; text: string }[];
};
type LinkState = "checking" | "invalid" | "expired" | "used" | "revoked" | "form" | "done";
type Field = "full_name" | "email" | "password" | "confirm";
type Invite = { name: string | null; email: string | null };
type LinkRow = { status: string; org_name?: string | null; site_name?: string | null; email: string | null };

const C = {
  orange: "#F97316", orangeDark: "#EA580C", orangeLight: "#FFF7ED",
  navy: "#0F1E3D", navyMid: "#13284F", navyLight: "#1E3A5F", white: "#FFFFFF",
  bg: "#F8FAFC", border: "#E5EDF6", borderHover: "#CBD5E1",
  text: "#0F172A", textSec: "#334155", textMuted: "#64748B", textFaint: "#94A3B8",
  onNavy: "#CBD5E1", onNavyFaint: "#8EA0BD", navyLine: "rgba(255,255,255,0.12)",
  green: "#10B981", greenLight: "#ECFDF5",
  red: "#EF4444", redDark: "#B91C1C", redLight: "#FEF2F2",
  amber: "#F59E0B", amberLight: "#FFFBEB",
};
// Self-hosted (public/fonts), so no visitor data goes to Google.
const SANS = "'IBM Plex Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif";
const DISPLAY = "'Space Grotesk','IBM Plex Sans',-apple-system,'Segoe UI',sans-serif";

// Same rules as the server (app/api/v1/signup/route.ts).
const PASSWORD_RULES: { label: string; ok: (p: string) => boolean }[] = [
  { label: "At least 12 characters", ok: (p) => p.length >= 12 },
  { label: "A letter", ok: (p) => /[A-Za-z]/.test(p) },
  { label: "A number", ok: (p) => /[0-9]/.test(p) },
];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function useHeadLinks() {
  useEffect(() => {
    const add = (attr: string, href: string, integrity?: string) => {
      if (document.querySelector(`link[${attr}]`)) return;
      const link = document.createElement("link");
      link.rel = "stylesheet"; link.href = href; link.setAttribute(attr, "");
      if (integrity) { link.integrity = integrity; link.crossOrigin = "anonymous"; }
      document.head.appendChild(link);
    };
    add("data-t360-fonts", "/fonts/fonts.css");
    add("data-tabler-icons", "https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css", "sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV");
  }, []);
}

function SignupContent({ cfg }: { cfg: SignupConfig }) {
  useHeadLinks();
  const router = useRouter();
  const token = useSearchParams().get("token") || "";

  const [state, setState] = useState<LinkState>("checking");
  const [invite, setInvite] = useState<Invite | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [serverErrors, setServerErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<{ text: string; login?: boolean } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) { setState("invalid"); return; }
    let cancelled = false;
    // Checks only this token; the token table itself is not readable by visitors.
    supabase.rpc(cfg.checkRpc, { p_token: token }).then(({ data, error }) => {
      if (cancelled) return;
      const row = (data as LinkRow[] | null)?.[0];
      if (error || !row) { setState("invalid"); return; }
      if (row.status === "used") { setState("used"); return; }
      if (row.status === "expired") { setState("expired"); return; }
      if (row.status === "revoked") { setState("revoked"); return; }
      setInvite({ name: row[cfg.nameField] ?? null, email: row.email });
      if (row.email) setEmail(row.email);
      setState("form");
    });
    return () => { cancelled = true; };
  }, [token, cfg.checkRpc, cfg.nameField]);

  const emailLocked = !!invite?.email;
  const errors: Partial<Record<Field, string>> = {
    full_name: fullName.trim() ? undefined : "Enter your full name.",
    email: EMAIL.test(email.trim()) ? undefined : "Enter a valid work email.",
    password: PASSWORD_RULES.every((r) => r.ok(password)) ? undefined : "Password does not meet the rules below.",
    confirm: confirm && confirm === password ? undefined : "Passwords do not match.",
  };
  const valid = Object.values(errors).every((e) => !e);
  const fieldError = (f: Field) => serverErrors[f] ?? (touched[f] ? errors[f] : undefined);

  function edit(f: Field, set: (v: string) => void) {
    return (v: string) => {
      set(v);
      if (serverErrors[f]) setServerErrors((s) => ({ ...s, [f]: undefined }));
      setFormError(null);
    };
  }

  async function submit() {
    setTouched({ full_name: true, email: true, password: true, confirm: true });
    if (!valid || submitting) return;
    setSubmitting(true); setFormError(null); setServerErrors({});
    try {
      const res = await apiFetch<{ email: string }>(cfg.apiPath, {
        method: "POST",
        body: JSON.stringify({ token, full_name: fullName.trim(), email: emailLocked ? "" : email.trim(), password }),
      });
      setState("done");
      const { error } = await supabase.auth.signInWithPassword({ email: res.email, password });
      if (!error) { router.push(cfg.nextHref); return; }
      // The account exists; signing in can be retried from the login page.
      setSubmitting(false);
    } catch (e) {
      setSubmitting(false);
      if (e instanceof ApiClientError) {
        if (e.code === "gone") { setState(/expired/i.test(e.message) ? "expired" : /cancelled/i.test(e.message) ? "revoked" : "used"); return; }
        if (e.code === "not_found") { setState("invalid"); return; }
        // Fix 14: the server says whether logging in would work (not when the email belongs to the other product).
        if (e.code === "conflict") { setFormError({ text: e.message, login: (e.details as { login?: boolean } | undefined)?.login !== false }); return; }
        if (e.code === "invalid_request" && Array.isArray(e.details)) {
          const byField: Partial<Record<Field, string>> = {};
          for (const d of e.details as { path: string; message: string }[]) {
            if (d.path === "full_name" || d.path === "email" || d.path === "password") byField[d.path] ??= d.message;
          }
          if (Object.keys(byField).length) { setServerErrors(byField); return; }
        }
        setFormError({ text: e.message });
        return;
      }
      setFormError({ text: `We could not reach ${cfg.product}. Check your connection and try again.` });
    }
  }

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexWrap: "wrap", background: C.bg, fontFamily: SANS, color: C.text }}>
      <BrandPanel cfg={cfg} orgName={state === "form" || state === "done" ? invite?.name ?? null : null} />
      <main style={{ flex: "1 1 460px", display: "flex", alignItems: "center", justifyContent: "center", padding: "40px 20px" }}>
        <div style={{ width: "100%", maxWidth: "420px" }}>
          {state === "checking" && (
            <div role="status" style={{ display: "flex", alignItems: "center", gap: "10px", justifyContent: "center", color: C.textMuted, fontSize: "13px" }}>
              <i className="ti ti-loader-2" style={{ fontSize: "18px" }} aria-hidden /> Checking your sign-up link…
            </div>
          )}
          {state === "invalid" && (
            <Notice icon="ti-link-off" tone="red" title="This link isn't valid"
              text="The sign-up link is incomplete or doesn't exist. Copy the full link from your invitation email, or ask for a new one."
              actions={<><Primary href={cfg.requestHref}>Request a new link</Primary><Secondary href={cfg.loginHref}>Log in</Secondary></>} />
          )}
          {state === "expired" && (
            <Notice icon="ti-clock-x" tone="amber" title="This link has expired"
              text="Sign-up links work for 7 days. Ask the person who invited you for a new one."
              actions={<><Primary href={cfg.requestHref}>Request a new link</Primary><Secondary href={cfg.loginHref}>Log in</Secondary></>} />
          )}
          {state === "revoked" && (
            <Notice icon="ti-ban" tone="red" title="This link was cancelled"
              text="The person who invited you has cancelled this sign-up link. Ask them for a new one."
              actions={<><Primary href={cfg.requestHref}>Request a new link</Primary><Secondary href={cfg.loginHref}>Log in</Secondary></>} />
          )}
          {state === "used" && (
            <Notice icon="ti-user-check" tone="navy" title="This link has already been used"
              text="An account was already created with this link. Log in with that account, or ask for a new link if it wasn't you."
              actions={<><Primary href={cfg.loginHref}>Log in</Primary><Secondary href={cfg.requestHref}>Request a new link</Secondary></>} />
          )}
          {state === "done" && (
            submitting
              ? <Notice icon="ti-circle-check" tone="green" title="Account created" text={`Signing you in and opening ${cfg.nextLabel}…`} />
              : <Notice icon="ti-circle-check" tone="green" title="Account created"
                  text={`Your account is ready, but we couldn't sign you in automatically. Log in to continue to ${cfg.nextLabel}.`}
                  actions={<Primary href={cfg.loginHref}>Log in</Primary>} />
          )}
          {state === "form" && (
            <form noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}
              style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: "16px", padding: "28px", boxShadow: "0 10px 30px rgba(15,30,61,0.06)" }}>
              <h1 style={{ fontFamily: DISPLAY, fontSize: "22px", fontWeight: 600, margin: "0 0 6px", letterSpacing: "-0.01em" }}>Create your account</h1>
              <p style={{ fontSize: "13px", color: C.textMuted, margin: "0 0 22px", lineHeight: 1.5 }}>
                {invite?.name ? <>You've been invited to set up <strong style={{ color: C.textSec }}>{invite.name}</strong> on {cfg.product}.</> : `You've been invited to ${cfg.product}.`}
              </p>

              {formError && (
                <div role="alert" style={{ display: "flex", gap: "8px", alignItems: "flex-start", fontSize: "12px", lineHeight: 1.5, marginBottom: "16px", padding: "10px 12px", borderRadius: "10px", background: C.redLight, color: C.redDark }}>
                  <i className="ti ti-alert-circle" style={{ fontSize: "16px", marginTop: "1px" }} aria-hidden />
                  <span>{formError.text}{formError.login && <> <a href={cfg.loginHref} style={{ color: C.redDark, fontWeight: 600 }}>Log in</a></>}</span>
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                <Input id="full_name" label="Full name" value={fullName} onChange={edit("full_name", setFullName)}
                  onBlur={() => setTouched((t) => ({ ...t, full_name: true }))} error={fieldError("full_name")}
                  placeholder="e.g. Jane Smith" autoComplete="name" />
                <Input id="email" label="Work email" type="email" value={email} onChange={edit("email", setEmail)}
                  onBlur={() => setTouched((t) => ({ ...t, email: true }))} error={fieldError("email")}
                  placeholder="you@organisation.com" autoComplete="email" readOnly={emailLocked}
                  hint={emailLocked ? "From your invitation. Your account will use this email." : undefined}
                  icon={emailLocked ? "ti-lock" : undefined} />
                <div>
                  <Input id="password" label="Password" type={showPwd ? "text" : "password"} value={password} onChange={edit("password", setPassword)}
                    onBlur={() => setTouched((t) => ({ ...t, password: true }))} error={serverErrors.password}
                    autoComplete="new-password"
                    trailing={
                      <button type="button" onClick={() => setShowPwd((s) => !s)} aria-label={showPwd ? "Hide password" : "Show password"}
                        style={{ background: "none", border: "none", cursor: "pointer", color: C.textMuted, padding: "4px", display: "flex" }}>
                        <i className={`ti ${showPwd ? "ti-eye-off" : "ti-eye"}`} style={{ fontSize: "17px" }} aria-hidden />
                      </button>
                    } />
                  <ul aria-label="Password rules" style={{ listStyle: "none", padding: 0, margin: "8px 0 0", display: "flex", flexWrap: "wrap", gap: "6px 14px" }}>
                    {PASSWORD_RULES.map((r) => {
                      const ok = r.ok(password);
                      const missed = !ok && !!touched.password;
                      return (
                        <li key={r.label} style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "11.5px", color: ok ? C.green : missed ? C.redDark : C.textMuted }}>
                          <i className={`ti ${ok ? "ti-circle-check-filled" : "ti-circle"}`} style={{ fontSize: "14px" }} aria-hidden />
                          {r.label}<span style={{ position: "absolute", left: "-9999px" }}>{ok ? " (met)" : " (not met)"}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
                <Input id="confirm" label="Confirm password" type={showPwd ? "text" : "password"} value={confirm} onChange={edit("confirm", setConfirm)}
                  onBlur={() => setTouched((t) => ({ ...t, confirm: true }))} error={fieldError("confirm")}
                  autoComplete="new-password"
                  icon={confirm && confirm === password ? "ti-check" : undefined} iconColor={C.green} />
              </div>

              <div style={{ marginTop: "20px", padding: "10px 12px", borderRadius: "10px", background: C.bg, border: `1px solid ${C.border}`, fontSize: "12px", color: C.textSec, lineHeight: 1.5 }}>
                <strong>What happens next:</strong> we create your account{emailLocked ? ` for ${invite?.email}` : ""}, this link stops working, and you continue to {cfg.nextLabel}.
              </div>

              <button type="submit" disabled={!valid || submitting}
                style={{ width: "100%", marginTop: "16px", padding: "12px", background: !valid || submitting ? C.borderHover : C.orange, color: C.white, border: "none", borderRadius: "10px", fontSize: "14px", fontWeight: 600, fontFamily: SANS, cursor: !valid || submitting ? "not-allowed" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", transition: "background .15s" }}>
                {submitting ? <><i className="ti ti-loader-2" aria-hidden /> Creating account…</> : <>Create account <i className="ti ti-arrow-right" aria-hidden /></>}
              </button>

              {/* Fix 14: no "Log in" when the email belongs to the other product; that login can't work here. */}
              {formError?.login !== false && (
                <p style={{ textAlign: "center", margin: "16px 0 0", fontSize: "12px", color: C.textMuted }}>
                  Already have an account? <a href={cfg.loginHref} style={{ color: C.orangeDark, textDecoration: "none", fontWeight: 600 }}>Log in</a>
                </p>
              )}
            </form>
          )}
        </div>
      </main>
    </div>
  );
}

function BrandPanel({ cfg, orgName }: { cfg: SignupConfig; orgName: string | null }) {
  const steps = cfg.steps;
  return (
    <aside style={{ flex: "1 1 360px", position: "relative", overflow: "hidden", background: `linear-gradient(150deg, ${C.navy} 0%, ${C.navyMid} 60%, ${C.navyLight} 100%)`, color: C.white, padding: "40px clamp(24px,5vw,56px)", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "36px" }}>
      <div aria-hidden style={{ position: "absolute", right: "-120px", top: "-120px", width: "360px", height: "360px", borderRadius: "50%", border: `1px solid ${C.navyLine}` }} />
      <div aria-hidden style={{ position: "absolute", right: "-60px", top: "-60px", width: "240px", height: "240px", borderRadius: "50%", border: `1px solid ${C.navyLine}` }} />
      <a href="/" style={{ fontFamily: DISPLAY, fontSize: "24px", fontWeight: 700, color: C.white, textDecoration: "none", position: "relative" }}>
        {cfg.brand[0]}<span style={{ color: C.orange }}>{cfg.brand[1]}</span>
      </a>
      <div style={{ position: "relative", maxWidth: "420px" }}>
        {orgName && (
          <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", padding: "5px 12px", borderRadius: "999px", background: "rgba(249,115,22,0.15)", color: "#FDBA74", marginBottom: "16px" }}>
            <i className="ti ti-building" aria-hidden /> {orgName}
          </div>
        )}
        <h2 style={{ fontFamily: DISPLAY, fontSize: "clamp(24px,3vw,32px)", lineHeight: 1.2, fontWeight: 600, margin: "0 0 28px", letterSpacing: "-0.015em" }}>
          {cfg.headline}
        </h2>
        <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "18px" }}>
          {steps.map((s, i) => (
            <li key={s.title} style={{ display: "flex", gap: "14px", alignItems: "flex-start" }}>
              <span style={{ flex: "0 0 28px", height: "28px", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: DISPLAY, fontSize: "13px", fontWeight: 600, background: i === 0 ? C.orange : "transparent", border: i === 0 ? "none" : `1px solid ${C.navyLine}`, color: i === 0 ? C.white : C.onNavyFaint }}>{i + 1}</span>
              <span>
                <span style={{ display: "block", fontSize: "14px", fontWeight: 600, color: i === 0 ? C.white : C.onNavy }}>{s.title}</span>
                <span style={{ display: "block", fontSize: "12.5px", color: C.onNavyFaint, marginTop: "2px" }}>{s.text}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div style={{ position: "relative", display: "flex", alignItems: "center", gap: "8px", fontSize: "11.5px", color: C.onNavyFaint }}>
        <i className="ti ti-shield-check" style={{ fontSize: "15px" }} aria-hidden />
        Designed for 21 CFR Part 11 · ICH E6(R3) · ISO 14155:2020
      </div>
    </aside>
  );
}

function Input(props: {
  id: string; label: string; value: string; onChange: (v: string) => void; onBlur: () => void;
  type?: string; placeholder?: string; autoComplete?: string; readOnly?: boolean;
  error?: string; hint?: string; icon?: string; iconColor?: string; trailing?: ReactNode;
}) {
  const [focus, setFocus] = useState(false);
  const border = props.error ? C.red : focus ? C.navyLight : C.border;
  return (
    <div>
      <label htmlFor={props.id} style={{ display: "block", fontSize: "12px", fontWeight: 600, color: C.textSec, marginBottom: "6px" }}>{props.label}</label>
      <div style={{ display: "flex", alignItems: "center", gap: "6px", border: `1px solid ${border}`, borderRadius: "10px", padding: "0 10px 0 12px", background: props.readOnly ? C.bg : C.white, boxShadow: focus && !props.error ? "0 0 0 3px rgba(30,58,95,0.10)" : "none", transition: "border-color .15s, box-shadow .15s" }}>
        <input id={props.id} name={props.id} value={props.value} type={props.type ?? "text"} placeholder={props.placeholder}
          autoComplete={props.autoComplete} readOnly={props.readOnly}
          aria-invalid={!!props.error} aria-describedby={props.error ? `${props.id}-error` : props.hint ? `${props.id}-hint` : undefined}
          onChange={(e) => props.onChange(e.target.value)}
          onFocus={() => setFocus(true)} onBlur={() => { setFocus(false); props.onBlur(); }}
          style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", fontSize: "14px", fontFamily: SANS, color: props.readOnly ? C.textSec : C.text, padding: "11px 0" }} />
        {props.icon && <i className={`ti ${props.icon}`} style={{ fontSize: "16px", color: props.iconColor ?? C.textFaint }} aria-hidden />}
        {props.trailing}
      </div>
      {props.error
        ? <div id={`${props.id}-error`} style={{ fontSize: "11.5px", color: C.redDark, marginTop: "5px" }}>{props.error}</div>
        : props.hint && <div id={`${props.id}-hint`} style={{ fontSize: "11.5px", color: C.textMuted, marginTop: "5px" }}>{props.hint}</div>}
    </div>
  );
}

function Notice({ icon, tone, title, text, actions }: { icon: string; tone: "red" | "amber" | "green" | "navy"; title: string; text: string; actions?: ReactNode }) {
  const tones = {
    red: { fg: C.redDark, bg: C.redLight }, amber: { fg: "#B45309", bg: C.amberLight },
    green: { fg: "#047857", bg: C.greenLight }, navy: { fg: C.navyLight, bg: "#EEF2F7" },
  }[tone];
  return (
    <div role={tone === "red" ? "alert" : "status"} style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: "16px", padding: "32px 28px", textAlign: "center", boxShadow: "0 10px 30px rgba(15,30,61,0.06)" }}>
      <div style={{ width: "52px", height: "52px", borderRadius: "50%", background: tones.bg, color: tones.fg, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px" }}>
        <i className={`ti ${icon}`} style={{ fontSize: "26px" }} aria-hidden />
      </div>
      <h1 style={{ fontFamily: DISPLAY, fontSize: "20px", fontWeight: 600, margin: "0 0 8px" }}>{title}</h1>
      <p style={{ fontSize: "13px", color: C.textMuted, lineHeight: 1.6, margin: 0 }}>{text}</p>
      {actions && <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "22px" }}>{actions}</div>}
    </div>
  );
}

function Primary({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} style={{ display: "block", padding: "11px", borderRadius: "10px", background: C.orange, color: C.white, fontSize: "13px", fontWeight: 600, textDecoration: "none" }}>{children}</a>;
}
function Secondary({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} style={{ display: "block", padding: "11px", borderRadius: "10px", border: `1px solid ${C.border}`, color: C.textSec, fontSize: "13px", fontWeight: 600, textDecoration: "none" }}>{children}</a>;
}

export function SignupFlow({ config }: { config: SignupConfig }) {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh", background: C.bg }} />}>
      <SignupContent cfg={config} />
    </Suspense>
  );
}
