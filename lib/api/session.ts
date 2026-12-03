"use client";

/**
 * Client-side session store for the API token.
 *
 * The token and refresh token live in localStorage so the SPA can attach the
 * Bearer header on every call. A separate, token-free cookie (`byn_session=1`)
 * is set alongside so `proxy.ts` has something to check: Proxy can read cookies
 * but not localStorage (see docs/INTEGRATION.md §4).
 */

const STORAGE_KEY = "byn:session:v1";
const SESSION_COOKIE = "byn_session";

export interface ApiUser {
  userId: string;
  username: string;
  name: string;
  role: "owner" | "staff";
}

export interface StoredSession {
  token: string;
  refreshToken: string;
  /** Epoch ms when the access token expires; used to refresh proactively. */
  expiresAt: number;
  user: ApiUser;
}

type Listener = (session: StoredSession | null) => void;
const listeners = new Set<Listener>();

let cache: StoredSession | null | undefined;

function read(): StoredSession | null {
  if (cache !== undefined) return cache;
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    cache = raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    cache = null;
  }
  return cache;
}

function setSessionCookie() {
  // Not HttpOnly on purpose: it carries no token, only "a session exists" so
  // Proxy can redirect. SameSite=Lax is enough for same-origin navigation.
  document.cookie = `${SESSION_COOKIE}=1; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
}

function clearSessionCookie() {
  document.cookie = `${SESSION_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

export function getSession(): StoredSession | null {
  return read();
}

export function getToken(): string | null {
  return read()?.token ?? null;
}

export function saveSession(session: StoredSession): void {
  cache = session;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Storage blocked (private mode): the session still works in memory.
  }
  setSessionCookie();
  for (const fn of listeners) fn(session);
}

export function clearSession(): void {
  cache = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore; nothing we can do if storage is blocked.
  }
  clearSessionCookie();
  for (const fn of listeners) fn(null);
}

/** Subscribe to session changes (login / logout / refresh). Returns an unsubscribe. */
export function onSessionChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Build a StoredSession from a login/refresh response (`expiresIn` is seconds). */
export function sessionFromAuth(auth: { token: string; refreshToken: string; expiresIn: number; user: ApiUser }): StoredSession {
  return {
    token: auth.token,
    refreshToken: auth.refreshToken,
    expiresAt: Date.now() + auth.expiresIn * 1000,
    user: auth.user,
  };
}
