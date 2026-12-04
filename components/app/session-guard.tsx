"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { PageSkeleton } from "@/components/app/ui";
import { me, logout as clearAuth } from "@/lib/api/auth";

import { clearSession, onSessionChange, type ApiUser } from "@/lib/api/session";

/**
 * Session guard around `app/(app)` (docs/INTEGRATION.md §4.3, layer 2).
 *
 * Confirms the token with the server via `GET /auth/me` and exposes the user.
 * If the session is gone or invalid, it sends the user to `/login?next=<path>`.
 * Per §4.4, it avoids `usePathname`/`useSearchParams` (which break the build
 * under Cache Components on dynamic routes) and reads `window.location` inside
 * an effect instead.
 */

interface SessionValue {
  user: ApiUser;
  logout: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <SessionGuard>");
  return ctx;
}

export function SessionGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<ApiUser | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active = true;

    let leaving = false;
    function goToLogin() {
      if (leaving) return;
      leaving = true;
      // Drop the byn_session cookie first, otherwise proxy.ts bounces /login back to /.
      clearSession();
      const path = window.location.pathname + window.location.search;
      const next = path.startsWith("/") && !path.startsWith("//") ? `?next=${encodeURIComponent(path)}` : "";
      router.replace(`/login${next}`);
    }

    // Don't pass an abort signal: in Strict Mode the first run is torn down
    // immediately, and aborting the only in-flight check leaves the guard
    // stuck on its loading skeleton. Instead, ignore the result if unmounted.
    me()
      .then((u) => {
        if (!active) return;
        setUser(u);
        setChecked(true);
      })
      .catch(() => {
        if (!active) return;
        goToLogin();
      });

    const unsubscribe = onSessionChange((session) => {
      if (!session) goToLogin();
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [router]);

  function logout() {
    clearAuth();
    router.replace("/login");
  }

  if (!checked || !user) {
    return (
      <div className="px-4 lg:px-8">
        <div className="mx-auto max-w-5xl">
          <PageSkeleton />
        </div>
      </div>
    );
  }

  return <SessionContext.Provider value={{ user, logout }}>{children}</SessionContext.Provider>;
}
