"use client";
import { useEffect, useState, type ReactNode } from "react";

// Shared look for first-run setup: TMF360 (/setup) and Site360 (/site360/setup). Colours and type are the public
// trial360os.com palette (public/trial360.html): navy, brand orange, Space Grotesk headings, IBM Plex Sans text.
// Only the look is shared; each page saves through its own route and database function.
export const C = {
  navy: "#0B1F3A", navyMid: "#122B4D", navyLine: "rgba(255,255,255,0.12)",
  brand: "#F26A1B", brandHover: "#DD5C10", brandSoft: "#FFF3EB", brandOnNavy: "#FDBA8C",
  ink: "#0F1B2D", body: "#475467", muted: "#5B6472", faint: "#8993A3",
  line: "#E4E7EC", line2: "#D0D5DD", bg: "#F7F9FC", white: "#FFFFFF",
  onNavy: "#D6DEEA", onNavyFaint: "#8EA0BD",
  ok: "#067647", okSoft: "#ECFDF3",
  red: "#D92D20", redDark: "#B42318", redSoft: "#FEF3F2",
  amber: "#B54708", amberSoft: "#FFFAEB",
};
// Self-hosted (public/fonts), so no visitor data goes to Google.
export const SANS = "'IBM Plex Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif";
export const DISPLAY = "'Space Grotesk','IBM Plex Sans',-apple-system,'Segoe UI',sans-serif";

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

export type SetupStep = { title: string; text: string; later?: boolean };

/** Top bar (favicon and wordmark top left, account top right), navy step rail, and the page's content. */
export function SetupShell(props: {
  product: string; email?: string; onSignOut?: () => void;
  steps?: SetupStep[]; step?: number; children: ReactNode;
}) {
  useHeadLinks();
  const { steps, step = 0 } = props;
  return (
    <div style={{ minHeight: "100vh", background: C.bg, fontFamily: SANS, color: C.ink, display: "flex", flexDirection: "column" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", padding: "12px clamp(16px,4vw,32px)", background: C.white, borderBottom: `1px solid ${C.line}` }}>
        <a href="/" aria-label="Trial360 OS home" style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none", color: C.ink }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/favicon.ico" alt="" width={32} height={32} style={{ width: "32px", height: "32px", borderRadius: "8px", display: "block" }} />
          <span style={{ fontFamily: DISPLAY, fontSize: "18px", fontWeight: 700, letterSpacing: "-0.01em" }}>
            Trial<span style={{ color: C.brand }}>360</span> <span style={{ fontWeight: 500, color: C.muted }}>OS</span>
          </span>
          <span style={{ fontSize: "12px", fontWeight: 600, color: C.navy, background: C.bg, border: `1px solid ${C.line}`, borderRadius: "999px", padding: "3px 10px" }}>{props.product} setup</span>
        </a>
        {props.email && (
          <div style={{ display: "flex", alignItems: "center", gap: "12px", fontSize: "13px", color: C.muted }}>
            <span style={{ display: "flex", alignItems: "center", gap: "6px" }}><i className="ti ti-user-circle" style={{ fontSize: "17px" }} aria-hidden />{props.email}</span>
            {props.onSignOut && (
              <button type="button" onClick={props.onSignOut} style={{ background: "none", border: `1px solid ${C.line}`, borderRadius: "8px", padding: "6px 12px", fontSize: "12px", fontWeight: 600, fontFamily: SANS, color: C.body, cursor: "pointer" }}>Sign out</button>
            )}
          </div>
        )}
      </header>

      <div style={{ flex: 1, display: "flex", flexWrap: "wrap", gap: "24px", alignItems: "flex-start", justifyContent: "center", padding: "32px clamp(16px,4vw,32px) 48px" }}>
        {steps && (
          <aside aria-label="Setup steps" style={{ flex: "1 1 260px", maxWidth: "320px", position: "relative", overflow: "hidden", borderRadius: "16px", padding: "24px", color: C.white, background: `linear-gradient(155deg, ${C.navy} 0%, ${C.navyMid} 100%)` }}>
            <div aria-hidden style={{ position: "absolute", right: "-90px", top: "-90px", width: "220px", height: "220px", borderRadius: "50%", border: `1px solid ${C.navyLine}` }} />
            <div style={{ position: "relative", fontSize: "11px", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: C.onNavyFaint, marginBottom: "16px" }}>Getting started</div>
            <ol style={{ position: "relative", listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "18px" }}>
              {steps.map((s, i) => {
                const n = i + 1;
                const done = n < step, current = n === step;
                return (
                  <li key={s.title} aria-current={current ? "step" : undefined} style={{ display: "flex", gap: "12px", alignItems: "flex-start" }}>
                    <span style={{ flex: "0 0 28px", height: "28px", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: DISPLAY, fontSize: "13px", fontWeight: 600, background: current || done ? C.brand : "transparent", border: current || done ? "none" : `1px solid ${C.navyLine}`, color: current || done ? C.white : C.onNavyFaint }}>
                      {done ? <i className="ti ti-check" aria-hidden /> : n}
                    </span>
                    <span>
                      <span style={{ display: "block", fontSize: "14px", fontWeight: 600, color: current ? C.white : C.onNavy }}>{s.title}</span>
                      <span style={{ display: "block", fontSize: "12.5px", lineHeight: 1.45, color: C.onNavyFaint, marginTop: "2px" }}>{s.text}</span>
                      {s.later && <span style={{ display: "inline-block", marginTop: "6px", fontSize: "11px", color: C.brandOnNavy }}>After setup, in {props.product}</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
          </aside>
        )}
        <main style={{ flex: "1 1 460px", maxWidth: steps ? "640px" : "460px", minWidth: 0 }}>{props.children}</main>
      </div>
    </div>
  );
}

export const card = { background: C.white, border: `1px solid ${C.line}`, borderRadius: "16px", padding: "clamp(20px,4vw,28px)", boxShadow: "0 10px 30px rgba(11,31,58,0.06)" };

export function Heading({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return (
    <div style={{ marginBottom: "22px" }}>
      <div style={{ fontSize: "12px", fontWeight: 600, color: C.brand, marginBottom: "6px" }}>{eyebrow}</div>
      <h1 style={{ fontFamily: DISPLAY, fontSize: "24px", fontWeight: 600, letterSpacing: "-0.015em", margin: "0 0 6px", color: C.ink }}>{title}</h1>
      <p style={{ fontSize: "13.5px", lineHeight: 1.55, color: C.muted, margin: 0 }}>{text}</p>
    </div>
  );
}

type FieldProps = { id: string; label: string; required?: boolean; error?: string; hint?: string; children: ReactNode };
export function Field({ id, label, required, error, hint, children }: FieldProps) {
  return (
    <div>
      <label htmlFor={id} style={{ display: "block", fontSize: "12.5px", fontWeight: 600, color: C.body, marginBottom: "6px" }}>
        {label}{required ? <span style={{ color: C.red }} aria-hidden> *</span> : <span style={{ fontWeight: 400, color: C.faint }}> (optional)</span>}
      </label>
      {children}
      {error
        ? <div id={`${id}-error`} style={{ fontSize: "12px", color: C.redDark, marginTop: "5px" }}>{error}</div>
        : hint && <div id={`${id}-hint`} style={{ fontSize: "12px", color: C.muted, marginTop: "5px", lineHeight: 1.45 }}>{hint}</div>}
    </div>
  );
}

const control = (error: boolean, focus: boolean) => ({
  width: "100%", boxSizing: "border-box" as const, fontSize: "14px", fontFamily: SANS, color: C.ink, background: C.white,
  border: `1px solid ${error ? C.red : focus ? C.navy : C.line2}`, borderRadius: "10px", padding: "10px 12px", outline: "none",
  boxShadow: focus && !error ? "0 0 0 3px rgba(11,31,58,0.10)" : "none", transition: "border-color .15s, box-shadow .15s",
});

export function TextInput(props: {
  id: string; value: string; onChange: (v: string) => void; onBlur?: () => void; error?: string;
  placeholder?: string; hasHint?: boolean; type?: string; autoComplete?: string; maxLength?: number; inputMode?: "numeric" | "text" | "email";
}) {
  const [focus, setFocus] = useState(false);
  return (
    <input id={props.id} name={props.id} value={props.value} type={props.type ?? "text"} placeholder={props.placeholder}
      autoComplete={props.autoComplete} maxLength={props.maxLength} inputMode={props.inputMode}
      aria-invalid={!!props.error} aria-describedby={props.error ? `${props.id}-error` : props.hasHint ? `${props.id}-hint` : undefined}
      onChange={(e) => props.onChange(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => { setFocus(false); props.onBlur?.(); }}
      style={control(!!props.error, focus)} />
  );
}

export function SelectInput(props: {
  id: string; value: string; onChange: (v: string) => void; onBlur?: () => void; error?: string;
  placeholder?: string; options: { value: string; label: string }[];
}) {
  const [focus, setFocus] = useState(false);
  return (
    <select id={props.id} name={props.id} value={props.value} aria-invalid={!!props.error} aria-describedby={props.error ? `${props.id}-error` : undefined}
      onChange={(e) => props.onChange(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => { setFocus(false); props.onBlur?.(); }}
      style={{ ...control(!!props.error, focus), color: props.value ? C.ink : C.faint, appearance: "auto" }}>
      {props.placeholder && <option value="" disabled>{props.placeholder}</option>}
      {props.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/** One choice from a few options, as a radio group of chips. */
export function Choices<T extends string>(props: { name: string; label: string; value: T | ""; onChange: (v: T) => void; options: { value: T; label: string; text?: string }[]; error?: string }) {
  return (
    <fieldset style={{ border: "none", padding: 0, margin: 0, minWidth: 0 }}>
      <legend style={{ fontSize: "12.5px", fontWeight: 600, color: C.body, marginBottom: "8px", padding: 0 }}>{props.label}<span style={{ color: C.red }} aria-hidden> *</span></legend>
      <div role="radiogroup" style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
        {props.options.map((o) => {
          const on = props.value === o.value;
          return (
            <label key={o.value} style={{ position: "relative", flex: o.text ? "1 1 200px" : "0 0 auto", display: "flex", flexDirection: "column", gap: "2px", cursor: "pointer", padding: o.text ? "10px 12px" : "8px 14px", borderRadius: "10px", border: `1px solid ${on ? C.brand : C.line2}`, background: on ? C.brandSoft : C.white, fontSize: "13px", fontWeight: on ? 600 : 500, color: on ? C.ink : C.body, transition: "border-color .15s, background .15s" }}>
              <input type="radio" name={props.name} value={o.value} checked={on} onChange={() => props.onChange(o.value)} style={{ position: "absolute", opacity: 0, width: 0, height: 0 }} />
              <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <i className={`ti ${on ? "ti-circle-check-filled" : "ti-circle"}`} style={{ fontSize: "15px", color: on ? C.brand : C.faint }} aria-hidden />{o.label}
              </span>
              {o.text && <span style={{ fontSize: "12px", fontWeight: 400, color: C.muted, lineHeight: 1.4 }}>{o.text}</span>}
            </label>
          );
        })}
      </div>
      {props.error && <div style={{ fontSize: "12px", color: C.redDark, marginTop: "5px" }}>{props.error}</div>}
    </fieldset>
  );
}

export function Alert({ text }: { text: string }) {
  return (
    <div role="alert" style={{ display: "flex", gap: "8px", alignItems: "flex-start", fontSize: "13px", lineHeight: 1.5, marginBottom: "18px", padding: "10px 12px", borderRadius: "10px", background: C.redSoft, color: C.redDark }}>
      <i className="ti ti-alert-circle" style={{ fontSize: "17px", marginTop: "1px" }} aria-hidden /><span>{text}</span>
    </div>
  );
}

export function NextLine({ children }: { children: ReactNode }) {
  return (
    <div style={{ marginTop: "22px", padding: "10px 12px", borderRadius: "10px", background: C.bg, border: `1px solid ${C.line}`, fontSize: "12.5px", color: C.body, lineHeight: 1.55 }}>
      <strong style={{ color: C.ink }}>What happens next:</strong> {children}
    </div>
  );
}

export function Buttons({ onBack, primary, disabled, busy, busyLabel }: { onBack?: () => void; primary: string; disabled: boolean; busy: boolean; busyLabel: string }) {
  const off = disabled || busy;
  return (
    <div style={{ display: "flex", gap: "10px", marginTop: "18px", flexWrap: "wrap-reverse" }}>
      {onBack && (
        <button type="button" onClick={onBack} disabled={busy} style={{ flex: "1 1 120px", padding: "12px", borderRadius: "10px", border: `1px solid ${C.line2}`, background: C.white, color: C.body, fontSize: "14px", fontWeight: 600, fontFamily: SANS, cursor: busy ? "not-allowed" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}>
          <i className="ti ti-arrow-left" aria-hidden /> Back
        </button>
      )}
      <button type="submit" disabled={off} style={{ flex: "2 1 200px", padding: "12px", borderRadius: "10px", border: "none", background: off ? C.line2 : C.brand, color: C.white, fontSize: "14px", fontWeight: 600, fontFamily: SANS, cursor: off ? "not-allowed" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", transition: "background .15s" }}>
        {busy ? <><i className="ti ti-loader-2" aria-hidden /> {busyLabel}</> : <>{primary} <i className="ti ti-arrow-right" aria-hidden /></>}
      </button>
    </div>
  );
}

export function Notice({ icon, tone, title, text, action }: { icon: string; tone: "red" | "amber" | "ok" | "navy"; title: string; text: string; action?: { label: string; href?: string; onClick?: () => void } }) {
  const t = { red: { fg: C.redDark, bg: C.redSoft }, amber: { fg: C.amber, bg: C.amberSoft }, ok: { fg: C.ok, bg: C.okSoft }, navy: { fg: C.navy, bg: "#EEF2F7" } }[tone];
  const btn = { display: "block", width: "100%", boxSizing: "border-box" as const, marginTop: "22px", padding: "11px", borderRadius: "10px", border: "none", background: C.brand, color: C.white, fontSize: "14px", fontWeight: 600, fontFamily: SANS, textDecoration: "none", cursor: "pointer" };
  return (
    <div role={tone === "red" ? "alert" : "status"} style={{ ...card, textAlign: "center", padding: "32px 28px" }}>
      <div style={{ width: "52px", height: "52px", borderRadius: "50%", background: t.bg, color: t.fg, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px" }}>
        <i className={`ti ${icon}`} style={{ fontSize: "26px" }} aria-hidden />
      </div>
      <h1 style={{ fontFamily: DISPLAY, fontSize: "20px", fontWeight: 600, margin: "0 0 8px" }}>{title}</h1>
      <p style={{ fontSize: "13.5px", color: C.muted, lineHeight: 1.6, margin: 0 }}>{text}</p>
      {action && (action.href ? <a href={action.href} style={btn}>{action.label}</a> : <button type="button" onClick={action.onClick} style={btn}>{action.label}</button>)}
    </div>
  );
}

export const grid2 = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" };
