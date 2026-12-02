"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { RouterProvider } from "react-aria-components";
import { createContext, Suspense, useContext, useMemo, useState, type ComponentType, type ReactNode } from "react";
import {
  RiAddLine,
  RiBox3Fill,
  RiBox3Line,
  RiContactsBook2Fill,
  RiContactsBook2Line,
  RiFileList3Fill,
  RiFileList3Line,
  RiHome5Fill,
  RiHome5Line,
  RiLogoutBoxRLine,
  RiRobot2Fill,
  RiRobot2Line,
  RiTruckFill,
  RiTruckLine,
  RiWallet3Fill,
  RiWallet3Line,
} from "@remixicon/react";
import { NewOrderDrawer } from "@/components/app/new-order-drawer";
import { useSession } from "@/components/app/session-guard";
import { ThemeSwitch } from "@/components/app/theme-switch";
import { PageSkeleton } from "@/components/app/ui";
import { Counter } from "@/components/base/badges/counter";
import { Button } from "@/components/base/buttons/button";
import { getBadges } from "@/lib/api/dashboard";
import { useApi } from "@/lib/api/use-api";
import { StoreProvider } from "@/lib/store";
import { cx } from "@/utils/cx";

type Icon = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;

interface NavItem {
  href: string;
  label: string;
  icon: Icon;
  activeIcon: Icon;
  mobile: boolean;
}

const NAV: NavItem[] = [
  { href: "/", label: "Beranda", icon: RiHome5Line, activeIcon: RiHome5Fill, mobile: true },
  { href: "/stok", label: "Stok", icon: RiBox3Line, activeIcon: RiBox3Fill, mobile: true },
  { href: "/pesanan", label: "Pesanan", icon: RiFileList3Line, activeIcon: RiFileList3Fill, mobile: true },
  { href: "/pelanggan", label: "Pelanggan", icon: RiContactsBook2Line, activeIcon: RiContactsBook2Fill, mobile: true },
  { href: "/pengiriman", label: "Pengiriman", icon: RiTruckLine, activeIcon: RiTruckFill, mobile: false },
  { href: "/bon", label: "Bon", icon: RiWallet3Line, activeIcon: RiWallet3Fill, mobile: true },
  { href: "/asisten", label: "Asisten", icon: RiRobot2Line, activeIcon: RiRobot2Fill, mobile: true },
];

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  if (href === "/pelanggan") return pathname.startsWith("/pelanggan") || pathname.startsWith("/toko");
  return pathname.startsWith(href);
}

interface ShellValue {
  openNewOrder: (storeId?: string) => void;
  /** Bump to refetch data (badges, etc.) after a mutation. */
  notifyChanged: () => void;
}
const ShellContext = createContext<ShellValue>({ openNewOrder: () => {}, notifyChanged: () => {} });
export const useShell = () => useContext(ShellContext);

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <RouterProvider navigate={router.push}>
      <Suspense fallback={<div className="px-4 lg:px-8"><div className="mx-auto max-w-5xl"><PageSkeleton /></div></div>}>
        <StoreProvider>
          <ShellFrame>{children}</ShellFrame>
        </StoreProvider>
      </Suspense>
    </RouterProvider>
  );
}

function ShellFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { logout } = useSession();
  const { data: badgeData, refresh: refreshBadges } = useApi((signal) => getBadges(signal), []);
  const badges = useMemo<Record<string, number>>(() => ({
    "/stok": badgeData?.lowStockCount ?? 0,
    "/bon": badgeData?.bonStoreCount ?? 0,
    "/pengiriman": badgeData?.pendingDeliveries ?? 0,
  }), [badgeData]);
  const [newOrder, setNewOrder] = useState<{ open: boolean; storeId?: string }>({ open: false });
  const shell = useMemo<ShellValue>(() => ({
    openNewOrder: (storeId) => setNewOrder({ open: true, storeId }),
    notifyChanged: refreshBadges,
  }), [refreshBadges]);
  const hideFab = pathname.startsWith("/asisten");

  return (
    <ShellContext.Provider value={shell}>
      <div className="flex min-h-dvh">
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 border-e border-separator-border bg-background-primary-default p-4 lg:flex">
          <div className="flex items-center gap-3 px-2 pt-2">
            <span className="flex size-9 items-center justify-center rounded-xl bg-accent-500 text-caption-1-bold text-text-white">BYN</span>
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-body-semibold text-text-primary">BYN Jaya Perkasa</span>
              <span className="truncate text-caption-1-regular text-text-secondary">Grosir minuman</span>
            </div>
          </div>
          <Button leadingIcon={RiAddLine} onClick={() => shell.openNewOrder()} className="w-full">
            Pesanan baru
          </Button>
          <nav aria-label="Menu utama" className="flex flex-col gap-1">
            {NAV.map((item) => {
              const active = isActive(pathname, item.href);
              const Icon = active ? item.activeIcon : item.icon;
              const badge = badges[item.href];
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "flex h-10 items-center gap-3 rounded-xl px-3 text-body-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                    active ? "bg-background-secondary-default text-text-primary" : "text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary",
                  )}
                >
                  <Icon className={cx("size-5", active ? "text-foreground-icon-primary" : "text-foreground-icon-secondary")} aria-hidden />
                  <span className="flex-1">{item.label}</span>
                  {badge ? <Counter color={active ? "primary" : "neutral"}>{badge}</Counter> : null}
                </Link>
              );
            })}
          </nav>
          <div className="mt-auto flex items-center justify-between gap-2 border-t border-separator-border px-1 pt-4">
            <button type="button" onClick={logout} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-body-2-medium text-text-secondary outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring">
              <RiLogoutBoxRLine className="size-4" aria-hidden />
              Keluar
            </button>
            <ThemeSwitch />
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-4 pb-[calc(env(safe-area-inset-bottom)+7.5rem)] lg:px-8 lg:pb-12">
          <div className="mx-auto w-full max-w-5xl">{children}</div>
        </main>
      </div>

      {!hideFab ? (
        <button
          type="button"
          onClick={() => shell.openNewOrder()}
          className="fixed end-4 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-30 flex h-14 items-center gap-2 rounded-full bg-accent-500 ps-4 pe-5 text-body-semibold text-text-white shadow-lg outline-none transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-2 lg:hidden"
        >
          <RiAddLine className="size-6" aria-hidden />
          Pesanan
        </button>
      ) : null}

      <nav
        aria-label="Menu utama"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-separator-border bg-background-primary-default/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <ul className="mx-auto grid max-w-lg grid-cols-6">
          {NAV.filter((n) => n.mobile).map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = active ? item.activeIcon : item.icon;
            const badge = badges[item.href];
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "relative flex h-16 flex-col items-center justify-center gap-1 text-caption-1-medium outline-none focus-visible:bg-background-secondary-hover",
                    active ? "text-text-primary" : "text-text-tertiary",
                  )}
                >
                  <span className="relative">
                    <Icon className={cx("size-6", active ? "text-accent-500" : "text-foreground-icon-tertiary")} aria-hidden />
                    {badge ? (
                      <span className="absolute -end-2.5 -top-1.5">
                        <Counter color="primary">{badge}</Counter>
                      </span>
                    ) : null}
                  </span>
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <NewOrderDrawer
        isOpen={newOrder.open}
        defaultStoreId={newOrder.storeId}
        onOpenChange={(open) => setNewOrder((s) => ({ ...s, open }))}
        onSaved={refreshBadges}
      />
    </ShellContext.Provider>
  );
}
