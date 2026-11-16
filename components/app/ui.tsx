"use client";

import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import { RiArrowLeftSLine } from "@remixicon/react";
import { ThemeSwitch } from "@/components/app/theme-switch";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { cx } from "@/utils/cx";

type Icon = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;

export function PageHeader({
  title,
  subtitle,
  back,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  back?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 -mx-4 flex items-center gap-2 bg-background-full/90 px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pb-3 backdrop-blur-md lg:static lg:mx-0 lg:bg-transparent lg:px-0 lg:pt-6 lg:backdrop-blur-none">
      {back ? (
        <Link
          href={back}
          aria-label="Kembali"
          className="-ms-1 flex size-10 shrink-0 items-center justify-center rounded-full text-foreground-icon-primary outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring"
        >
          <RiArrowLeftSLine className="size-6 rtl:-scale-x-100" aria-hidden />
        </Link>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <h1 className="truncate text-title-2-semibold text-text-primary">{title}</h1>
        {subtitle ? <p className="truncate text-body-2-regular text-text-secondary">{subtitle}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {actions}
        <ThemeSwitch className="lg:hidden" />
      </div>
    </header>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <section className={cx("rounded-3xl border border-border-button-default bg-background-primary-default p-4", className)}>
      {children}
    </section>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 px-1 pb-2">
      <h2 className="text-headline-semibold text-text-primary">{children}</h2>
      {action}
    </div>
  );
}

export function ListRow({
  href,
  onClick,
  leading,
  title,
  subtitle,
  trailing,
  className,
}: {
  href?: string;
  onClick?: () => void;
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  const body = (
    <>
      {leading}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="truncate text-body-medium text-text-primary">{title}</div>
        {subtitle ? <div className="truncate text-body-2-regular text-text-secondary">{subtitle}</div> : null}
      </div>
      {trailing ? <div className="flex shrink-0 flex-col items-end gap-1 text-end">{trailing}</div> : null}
    </>
  );
  const cls = cx(
    "flex min-h-14 w-full items-center gap-3 px-4 py-3 text-start outline-none transition-colors",
    (href || onClick) && "cursor-pointer hover:bg-background-secondary-hover focus-visible:bg-background-secondary-hover",
    className,
  );
  if (href) return <Link href={href} className={cls}>{body}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={cls}>{body}</button>;
  return <div className={cls}>{body}</div>;
}

export function List({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default divide-y divide-separator-border", className)}>
      {children}
    </div>
  );
}

export function IconTile({ icon: Icon, className }: { icon: Icon; className?: string }) {
  return (
    <span className={cx("flex size-10 shrink-0 items-center justify-center rounded-2xl bg-background-secondary-default", className)}>
      <Icon className="size-5 text-foreground-icon-secondary" aria-hidden />
    </span>
  );
}

export function EmptyState({ icon: Icon, title, description, action }: { icon: Icon; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-border-button-default px-6 py-10 text-center">
      <Icon className="size-8 text-foreground-icon-tertiary" aria-hidden />
      <p className="text-body-medium text-text-primary">{title}</p>
      {description ? <p className="text-body-2-regular text-text-secondary">{description}</p> : null}
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="flex flex-col gap-4 pt-6" aria-busy="true" aria-label="Memuat">
      <Skeleton className="h-8 w-40" shape="text" />
      <div className="grid grid-cols-2 gap-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <Skeleton className="h-48" />
      <Skeleton className="h-48" />
    </div>
  );
}
