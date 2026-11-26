"use client";

import { useState, type FormEvent } from "react";
import { RiLockLine, RiMailLine } from "@remixicon/react";
import { useRouter } from "next/navigation";
import { ThemeSwitch } from "@/components/app/theme-switch";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";

export function LoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  // UI only: Supabase Auth replaces this check when the backend lands.
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.includes("@") || password.length < 6) {
      setError("Masukkan email yang benar dan kata sandi minimal 6 karakter.");
      return;
    }
    router.push("/");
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
          <Input label="Email" type="email" autoComplete="email" inputDir="ltr" leadingIcon={RiMailLine} value={email} onChange={(v) => { setEmail(v); setError(null); }} isRequired />
          <Input label="Kata sandi" type="password" autoComplete="current-password" leadingIcon={RiLockLine} value={password} onChange={(v) => { setPassword(v); setError(null); }} isRequired />
          {error ? <p role="alert" className="text-body-2-medium text-text-error-primary">{error}</p> : null}
          <Button type="submit" className="h-11 w-full">Masuk</Button>
        </form>
      </div>
    </main>
  );
}
