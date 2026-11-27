"use client";

import { apiRequest } from "./client";
import { clearSession, getSession, sessionFromAuth, saveSession, type ApiUser } from "./session";

interface AuthResponse {
  token: string;
  expiresIn: number;
  refreshToken: string;
  user: ApiUser;
}

/** Log in with a username (team contract 3.1, not an email). Stores the session. */
export async function login(username: string, password: string): Promise<ApiUser> {
  const auth = await apiRequest<AuthResponse>("/auth/login", {
    method: "POST",
    body: { username, password },
    auth: false,
  });
  saveSession(sessionFromAuth(auth));
  return auth.user;
}

/** Confirm the token with the server and return the current user (layer 2 guard). */
export function me(signal?: AbortSignal): Promise<ApiUser> {
  return apiRequest<ApiUser>("/auth/me", { signal });
}

/** Clear the local session. There is no logout endpoint; the token just expires. */
export function logout(): void {
  clearSession();
}

export { getSession };
