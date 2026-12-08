"use client";
// Part 43 F / 44: platform-admin sign-in for both admin portals: password, admin check, then two-factor (set up or
// enter the code). The server checks admin access and the two-factor step again on every /api/v1/admin/* call;
// this only decides which screen to show.
import { useEffect, useState } from "react";
import { supabase } from "../../../lib/supabase";
import { mfaStage, type MfaStage } from "./mfa";

export function useAdminSession(onReady: () => void) {
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [mfa, setMfa] = useState<MfaStage>("set_up");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [signingIn, setSigningIn] = useState(false);

  async function admit(userEmail: string | undefined) {
    const { data } = await supabase.from("admin_users").select("email").eq("email", userEmail ?? "").eq("is_active", true).maybeSingle();
    if (!data) { setAuthError("You do not have admin access."); return; }
    const stage = await mfaStage();
    setMfa(stage);
    setAdminEmail(data.email as string);
    if (stage === "done") await ready();
  }

  async function ready() {
    await supabase.rpc("record_admin_login");
    onReady();
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => { if (session?.user) admit(session.user.email); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function signIn() {
    setAuthError(""); setSigningIn(true);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setAuthError(error.message);
    else if (data.user) await admit(data.user.email);
    setSigningIn(false);
  }

  async function signOut() {
    await supabase.auth.signOut();
    setAdminEmail(null);
    setMfa("set_up");
    setPassword("");
  }

  /** Called by the two-factor screen once the code is accepted (the session is now aal2). */
  async function mfaDone() {
    setMfa("done");
    await ready();
  }

  return { adminEmail, mfa, mfaDone, email, setEmail, password, setPassword, authError, signingIn, signIn, signOut };
}
