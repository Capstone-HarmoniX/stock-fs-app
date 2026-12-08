"use client";

import { useEffect, useRef, useState } from "react";
import { RiAddLine, RiFileList3Line, RiSparkling2Fill } from "@remixicon/react";
import { cx } from "@/utils/cx";

/** Hidden while the page scrolls down, back as soon as it scrolls up. */
function useHideOnScrollDown() {
  const [hidden, setHidden] = useState(false);
  const last = useRef(0);
  useEffect(() => {
    last.current = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - last.current;
      if (Math.abs(delta) < 8) return;
      setHidden(delta > 0 && y > 80);
      last.current = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return hidden;
}

const ITEM =
  "flex h-12 items-center gap-2 rounded-full ps-4 pe-5 text-body-semibold shadow-lg outline-none transition-[translate,opacity] duration-200 ease-out focus-visible:ring-2 focus-visible:ring-border-focus-ring";

/** Phone-only shortcuts folded into one button so they cover as little of the page as possible. */
export function QuickActions({ onNewOrder, onAssistant, busy }: { onNewOrder: () => void; onAssistant: () => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const scrolledAway = useHideOnScrollDown();
  const hidden = scrolledAway && !open;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const pick = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div className="lg:hidden">
      {open ? <div aria-hidden className="fixed inset-0 z-30 bg-background-full/60" onClick={() => setOpen(false)} /> : null}
      <div
        className={cx(
          "fixed end-4 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-30 flex flex-col items-end gap-3 transition-[translate,opacity] duration-200 ease-out",
          hidden && "pointer-events-none translate-y-4 opacity-0",
        )}
      >
        <div id="quick-actions" hidden={!open} className="flex flex-col items-end gap-3">
          <button type="button" onClick={pick(onAssistant)} className={cx(ITEM, "border border-border-button-default bg-background-primary-default text-text-primary")}>
            <RiSparkling2Fill className="size-5 text-text-accent" aria-hidden />
            Asisten
          </button>
          <button type="button" onClick={pick(onNewOrder)} className={cx(ITEM, "bg-accent-600 text-text-white")}>
            <RiFileList3Line className="size-5" aria-hidden />
            Pesanan baru
          </button>
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="quick-actions"
          aria-label={open ? "Tutup pintasan" : "Pintasan"}
          className="relative flex size-14 items-center justify-center rounded-full bg-accent-600 text-text-white shadow-lg outline-none transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-2"
        >
          <RiAddLine className={cx("size-7 transition-transform duration-200 ease-out", open && "rotate-45")} aria-hidden />
          {busy && !open ? <span className="absolute end-1 top-1 size-3 animate-pulse rounded-full border-2 border-background-primary-default bg-accent-300" aria-hidden /> : null}
        </button>
      </div>
    </div>
  );
}
