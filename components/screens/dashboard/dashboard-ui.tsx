"use client";

import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import {
  RiArrowRightDownLine,
  RiArrowRightUpLine,
  RiCalendarLine,
  RiCheckLine,
  RiExpandUpDownLine,
  RiSearchLine,
} from "@remixicon/react";
import { animate, useReducedMotion } from "motion/react";
import type { ProductOption } from "@/lib/api/dashboard-v2";
import { cx } from "@/utils/cx";

type IconComponent = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;

export interface KpiBadge {
  text: string;
  tone: "lime" | "rose" | "blue" | "amber" | "neutral";
  direction?: "up" | "down";
}

const BADGE_CLASSES: Record<KpiBadge["tone"], string> = {
  lime: "bg-[#E7F8C6] text-[#3E7B12]",
  rose: "bg-[#FCE4E6] text-[#C62828]",
  blue: "bg-[#DCEAFE] text-[#2563EB]",
  amber: "bg-[#FEF0D4] text-[#B45309]",
  neutral: "bg-background-secondary-default text-text-secondary",
};

/** Rolls from the last shown value (0 at first) up to `target`, then holds still. */
function useCountUp(target: number | null | undefined) {
  const reduceMotion = useReducedMotion();
  const [shown, setShown] = useState<number | null>(null);
  const from = useRef(0);

  useEffect(() => {
    if (target == null || reduceMotion) return;
    const whole = Number.isInteger(target);
    const controls = animate(from.current, target, {
      duration: 0.9,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => {
        from.current = v;
        setShown(whole ? Math.round(v) : v);
      },
    });
    return () => controls.stop();
  }, [target, reduceMotion]);

  if (target == null) return null;
  return reduceMotion ? target : (shown ?? 0);
}

export function DashboardKpiCard({
  icon: Icon,
  label,
  value,
  format,
  badge,
}: {
  icon: IconComponent;
  label: string;
  value: number | null | undefined;
  format: (n: number) => string;
  badge?: KpiBadge | null;
}) {
  const shown = useCountUp(value);
  return (
    <div className="flex flex-col justify-between gap-3 rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-card">
      <Icon className="size-5 text-text-secondary" aria-hidden />
      <div className="flex flex-col gap-1">
        <span className="text-body-2-regular text-text-secondary">{label}</span>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-title-2-semibold text-text-primary tabular-nums">
            {value == null || shown == null ? (
              "—"
            ) : (
              <>
                <span aria-hidden>{format(shown)}</span>
                <span className="sr-only">{format(value)}</span>
              </>
            )}
          </span>
          {badge ? (
            <span className={cx("inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-caption-1-medium tabular-nums", BADGE_CLASSES[badge.tone])}>
              <span>{badge.text}</span>
              {badge.direction === "up" ? <RiArrowRightUpLine className="size-3.5" aria-hidden /> : null}
              {badge.direction === "down" ? <RiArrowRightDownLine className="size-3.5" aria-hidden /> : null}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function DashboardChartCard({
  title,
  subtitle,
  controls,
  children,
  className,
}: {
  title: string;
  subtitle: string;
  controls?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx("flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-primary-default p-5 shadow-card", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-headline-semibold text-text-primary">{title}</h2>
          <p className="text-caption-1-regular text-text-secondary">{subtitle}</p>
        </div>
        {controls ? <div className="flex flex-wrap items-center gap-2">{controls}</div> : null}
      </div>
      {children}
    </section>
  );
}

function useOutsideClose(ref: React.RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, ref]);
}

export function RadioPopover<T extends string>({
  label,
  value,
  options,
  onChange,
  icon = "chevron",
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  icon?: "chevron" | "calendar";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutsideClose(ref, open, () => setOpen(false));

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "flex items-center gap-2 rounded-xl border bg-background-primary-default px-3 py-1.5 text-body-2-medium text-text-primary shadow-card transition-colors hover:bg-background-secondary-hover",
          open ? "border-[#3B82F6] ring-2 ring-[#3B82F6]/20" : "border-border-button-default",
        )}
      >
        <span>{label}</span>
        {icon === "calendar" ? (
          <RiCalendarLine className="size-4 text-text-tertiary" aria-hidden />
        ) : (
          <RiExpandUpDownLine className="size-4 text-text-tertiary" aria-hidden />
        )}
      </button>
      {open ? (
        <div className="absolute right-0 z-30 mt-2 min-w-[210px] rounded-2xl border border-border-button-default bg-background-primary-default p-2 shadow-dropdown">
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start text-body-2-regular text-text-primary hover:bg-background-secondary-hover"
              >
                <span
                  className={cx(
                    "flex size-4 shrink-0 items-center justify-center rounded-full border",
                    active ? "border-[#2563EB] bg-[#2563EB]" : "border-border-button-default bg-background-primary-default",
                  )}
                >
                  {active ? <span className="size-1.5 rounded-full bg-white" /> : null}
                </span>
                <span className={active ? "font-medium text-text-primary" : "text-text-secondary"}>{opt.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function DateRangePopover({
  label = "Rentang Waktu",
  startDate,
  endDate,
  onApply,
  presets,
}: {
  label?: string;
  startDate: string;
  endDate: string;
  onApply: (start: string, end: string) => void;
  presets?: { label: string; startDate: string; endDate: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(startDate);
  const [draftEnd, setDraftEnd] = useState(endDate);
  const ref = useRef<HTMLDivElement>(null);
  useOutsideClose(ref, open, () => setOpen(false));

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          if (!open) {
            setDraftStart(startDate);
            setDraftEnd(endDate);
          }
          setOpen((o) => !o);
        }}
        className={cx(
          "flex items-center gap-2 rounded-xl border bg-background-primary-default px-3 py-1.5 text-body-2-medium text-text-primary shadow-card transition-colors hover:bg-background-secondary-hover",
          open ? "border-[#3B82F6] ring-2 ring-[#3B82F6]/20" : "border-border-button-default",
        )}
      >
        <span>{label}</span>
        <RiCalendarLine className="size-4 text-text-tertiary" aria-hidden />
      </button>
      {open ? (
        <div className="absolute right-0 z-30 mt-2 w-72 rounded-2xl border border-border-button-default bg-background-primary-default p-3 shadow-dropdown">
          {presets?.length ? (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {presets.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    onApply(p.startDate, p.endDate);
                    setOpen(false);
                  }}
                  className="rounded-lg bg-background-secondary-default px-2.5 py-1 text-caption-1-medium text-text-primary hover:bg-background-secondary-hover"
                >
                  {p.label}
                </button>
              ))}
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-caption-1-medium text-text-secondary">
              Dari
              <input
                type="date"
                value={draftStart}
                onChange={(e) => setDraftStart(e.target.value)}
                className="rounded-lg border border-border-button-default bg-background-primary-default px-2.5 py-1.5 text-body-2-regular text-text-primary"
              />
            </label>
            <label className="flex flex-col gap-1 text-caption-1-medium text-text-secondary">
              Sampai
              <input
                type="date"
                value={draftEnd}
                onChange={(e) => setDraftEnd(e.target.value)}
                className="rounded-lg border border-border-button-default bg-background-primary-default px-2.5 py-1.5 text-body-2-regular text-text-primary"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                if (draftStart && draftEnd && draftStart <= draftEnd) {
                  onApply(draftStart, draftEnd);
                  setOpen(false);
                }
              }}
              className="mt-1 rounded-xl bg-[#2563EB] px-3 py-1.5 text-body-2-medium text-white hover:bg-[#1D4ED8]"
            >
              Terapkan
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function SearchProductPopover({
  products,
  selectedProductId,
  onSelect,
}: {
  products: ProductOption[];
  selectedProductId: string | null;
  onSelect: (productId: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useOutsideClose(ref, open, () => setOpen(false));

  const selectedName = products.find((p) => p.productId === selectedProductId)?.productName;
  const filtered = products.filter((p) => p.productName.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "flex items-center gap-2 rounded-xl border bg-background-primary-default px-3 py-1.5 text-body-2-medium text-text-primary shadow-card transition-colors hover:bg-background-secondary-hover",
          open ? "border-[#3B82F6] ring-2 ring-[#3B82F6]/20" : "border-border-button-default",
        )}
      >
        <span className="max-w-[140px] truncate">{selectedName ?? "Cari Produk"}</span>
        <RiSearchLine className="size-4 text-text-tertiary" aria-hidden />
      </button>
      {open ? (
        <div className="absolute right-0 z-30 mt-2 w-64 rounded-2xl border border-border-button-default bg-background-primary-default p-2 shadow-dropdown">
          <div className="mb-2 flex items-center gap-2 rounded-xl border border-border-button-default bg-background-secondary-default px-2.5 py-1.5">
            <RiSearchLine className="size-4 shrink-0 text-text-tertiary" aria-hidden />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama produk..."
              className="w-full bg-transparent text-body-2-regular text-text-primary outline-none placeholder:text-text-tertiary"
              autoFocus
            />
          </div>
          <div className="max-h-56 overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                onSelect(null);
                setOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-start text-body-2-regular text-text-primary hover:bg-background-secondary-hover"
            >
              <span>Semua Produk</span>
              {selectedProductId === null ? <RiCheckLine className="size-4 text-[#2563EB]" /> : null}
            </button>
            {filtered.map((p) => (
              <button
                key={p.productId}
                type="button"
                onClick={() => {
                  onSelect(p.productId);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-start text-body-2-regular text-text-primary hover:bg-background-secondary-hover"
              >
                <span className="truncate">{p.productName}</span>
                {selectedProductId === p.productId ? <RiCheckLine className="size-4 shrink-0 text-[#2563EB]" /> : null}
              </button>
            ))}
            {filtered.length === 0 ? (
              <p className="px-2.5 py-2 text-caption-1-regular text-text-tertiary">Produk tidak ditemukan</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function formatShortSlashDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function DashboardLoadError({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-xl bg-background-tertiary-error px-3 py-2 text-body-2-medium text-text-error-primary">
      Sebagian data dashboard gagal dimuat: {message}
    </p>
  );
}
