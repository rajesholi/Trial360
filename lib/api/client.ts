// Browser-side caller for /api/v1: attaches the current session token and turns
// error responses into thrown ApiClientErrors with the server's code and message.
import { supabase } from "../supabase";

export class ApiClientError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

/** Authorization header for the current session, for calls that don't go through apiFetch. */
export async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// Part 32e (D144): before the first signature of a session the server answers 428 signing_identity_required. A
// dialog registered here (SigningIdentityDialog) asks for user ID, password and, the first time, the e-signature
// statement; when it confirms, the original request is sent again once. Panels that sign need no change.
export type SigningPrompt = (details: { acknowledged?: boolean; statement?: { version: string; text: string } }) => Promise<boolean>;
let signingPrompt: SigningPrompt | null = null;
export function setSigningPrompt(prompt: SigningPrompt | null) {
  signingPrompt = prompt;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  const res = await fetch(`/api/v1${path}`, { ...init, headers });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = body?.error ?? {};
    if (err.code === "signing_identity_required" && signingPrompt && !retried && (await signingPrompt(err.details ?? {}))) {
      return apiFetch<T>(path, init, true);
    }
    throw new ApiClientError(res.status, err.code ?? "internal", err.message ?? res.statusText, err.details);
  }
  return body as T;
}
