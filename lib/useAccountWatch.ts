'use client';
// Fix 24: TMF360 and Site360 run on one domain with one Supabase session per browser, so every tab shares one login.
// Signing in (or out) in another tab silently changes who this tab acts as. Pages that were opened as one person
// watch for that and stop, instead of showing stale screens or saving work under another name.
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type AccountChange = { kind: 'switched'; email: string | null } | { kind: 'signed-out' } | null;

let leaving = false;

/** Sign out on purpose and go to `url`, without the watcher treating it as a change from another tab. */
export async function signOutTo(url: string): Promise<void> {
  leaving = true;
  await supabase.auth.signOut();
  window.location.href = url;
}

/** Watches the shared browser login while this page acts as `userId`; returns what changed, if anything. */
export function useAccountWatch(userId: string | null | undefined): AccountChange {
  const [change, setChange] = useState<AccountChange>(null);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    const compare = (id: string | null, email: string | null) => {
      if (!live || leaving || id === userId) return;
      setChange(id ? { kind: 'switched', email } : { kind: 'signed-out' });
    };
    // Same-tab and cross-tab changes that supabase-js reports.
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => compare(session?.user?.id ?? null, session?.user?.email ?? null));
    // Another tab writing the stored session (backup for browsers where the broadcast does not arrive).
    const onStorage = (e: StorageEvent) => {
      if (!e.key || !/^sb-.+-auth-token$/.test(e.key)) return;
      try {
        const s = e.newValue ? JSON.parse(e.newValue) : null;
        compare(s?.user?.id ?? null, s?.user?.email ?? null);
      } catch { /* not a session value */ }
    };
    // Coming back to this tab: re-read the stored session.
    const recheck = () => {
      if (document.visibilityState !== 'visible') return;
      void supabase.auth.getSession().then(({ data }) => compare(data.session?.user?.id ?? null, data.session?.user?.email ?? null));
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      live = false;
      sub.subscription.unsubscribe();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [userId]);
  return change;
}
