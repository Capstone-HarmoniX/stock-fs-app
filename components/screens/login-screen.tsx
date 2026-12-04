"use client";

import { useState, type FormEvent } from "react";
import { RiLockLine, RiUserLine } from "@remixicon/react";
import { useSearchParams } from "next/navigation";
import { ThemeSwitch } from "@/components/app/theme-switch";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { ApiError } from "@/lib/api/client";
import { login } from "@/lib/api/auth";

export function LoginScreen() {
  const params = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // Only follow an internal path from ?next= (starts with "/", not "//").
  const nextParam = params.get("next");
  const next = nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (!username.trim() || password.length < 6) {
      setError("Masukkan username dan kata sandi minimal 6 karakter.");
      return;
    }
    setPending(true);
    try {
      await login(username.trim(), password);
      // Hard navigation: a client-side router.replace can reuse a cached/prefetched
      // proxy redirect (/ -> /login) from before the byn_session cookie existed.
      window.location.replace(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Tidak bisa masuk. Coba lagi.");
      setPending(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background-full px-4 py-10">
      <div className="absolute end-4 top-4">
        <ThemeSwitch />
      </div>
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-3xl border border-border-button-default bg-background-primary-default p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-accent-500 text-body-bold text-text-white">BYN</span>
          <div className="flex flex-col gap-1">
            <h1 className="text-title-2-semibold text-text-primary">Masuk</h1>
            <p className="text-body-2-regular text-text-secondary">BYN Jaya Perkasa Grosir</p>
          </div>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Input label="Username" autoComplete="username" inputDir="ltr" leadingIcon={RiUserLine} value={username} onChange={(v) => { setUsername(v); setError(null); }} isRequired isDisabled={pending} />
          <Input label="Kata sandi" type="password" autoComplete="current-password" leadingIcon={RiLockLine} value={password} onChange={(v) => { setPassword(v); setError(null); }} isRequired isDisabled={pending} />
          {error ? <p role="alert" className="text-body-2-medium text-text-error-primary">{error}</p> : null}
          <Button type="submit" className="h-11 w-full" disabled={pending}>{pending ? "Memproses…" : "Masuk"}</Button>
        </form>
      </div>
    </main>
  );
}
