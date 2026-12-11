"use client";

import { useState, type FormEvent } from "react";
import { RiErrorWarningLine, RiEyeLine, RiEyeOffLine, RiLockLine, RiUserLine } from "@remixicon/react";
import { useSearchParams } from "next/navigation";
import { BrandMark } from "@/components/app/brand";
import { ThemeSwitch } from "@/components/app/theme-switch";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { ApiError } from "@/lib/api/client";
import { login } from "@/lib/api/auth";

export function LoginScreen() {
  const params = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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
    <main className="relative flex min-h-dvh flex-col items-center justify-center bg-background-full px-4 py-10">
      <div className="absolute end-4 top-4">
        <ThemeSwitch />
      </div>
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-sm">
        <div className="flex flex-col items-center gap-3">
          <BrandMark size="lg" />
          <h1 className="text-title-3-semibold text-text-primary">BYN Jaya Perkasa</h1>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Input
            label="Username"
            autoComplete="username"
            inputDir="ltr"
            leadingIcon={RiUserLine}
            value={username}
            onChange={(v) => { setUsername(v); setError(null); }}
            isRequired
            isDisabled={pending}
          />
          <Input
            label="Kata sandi"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            leadingIcon={RiLockLine}
            value={password}
            onChange={(v) => { setPassword(v); setError(null); }}
            isRequired
            isDisabled={pending}
            trailingAddon={
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Sembunyikan sandi" : "Tampilkan sandi"}
                aria-pressed={showPassword}
                className="-m-1 flex cursor-pointer items-center justify-center rounded-md p-1 text-foreground-icon-secondary outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                {showPassword ? <RiEyeOffLine className="size-4" aria-hidden /> : <RiEyeLine className="size-4" aria-hidden />}
              </button>
            }
          />
          {error ? (
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-background-tertiary-error px-3 py-2 text-body-2-medium text-text-error-primary">
              <RiErrorWarningLine className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          ) : null}
          <Button type="submit" className="mt-2 h-11 w-full" disabled={pending}>{pending ? "Memproses…" : "Masuk"}</Button>
        </form>
      </div>
    </main>
  );
}
