"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { RiErrorWarningLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import type { Result } from "@/lib/types";
import { useIsDesktop } from "@/lib/use-media";

export function FormDrawer({
  isOpen,
  onOpenChange,
  title,
  description,
  submitLabel,
  onSubmit,
  children,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  submitLabel: string;
  /** Return the domain result; the sheet closes on success and shows the error otherwise. */
  onSubmit: () => Result<unknown>;
  children: ReactNode;
}) {
  const desktop = useIsDesktop();
  const [error, setError] = useState<string | null>(null);

  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={(open) => { setError(null); onOpenChange(open); }}
      placement={desktop ? "end" : "bottom"}
      className="max-h-[92dvh]"
    >
      {({ close }) => {
        const submit = (e: FormEvent) => {
          e.preventDefault();
          const r = onSubmit();
          if (r.ok) { setError(null); close(); } else setError(r.error);
        };
        return (
          <>
            <DrawerHeader title={title} description={description} closeLabel="Tutup" />
            <DrawerBody>
              <form id="form-drawer" onSubmit={submit} onChange={() => setError(null)} className="flex flex-col gap-4" noValidate>
                {children}
                {error ? (
                  <p role="alert" className="flex items-start gap-2 rounded-xl bg-background-tertiary-error px-3 py-2 text-body-2-medium text-text-error-primary">
                    <RiErrorWarningLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {error}
                  </p>
                ) : null}
              </form>
            </DrawerBody>
            <DrawerFooter>
              <Button variant="secondary" onClick={close} className="h-11 flex-1 sm:flex-none">Batal</Button>
              <Button type="submit" form="form-drawer" className="h-11 flex-1 sm:flex-none">{submitLabel}</Button>
            </DrawerFooter>
          </>
        );
      }}
    </Drawer>
  );
}
