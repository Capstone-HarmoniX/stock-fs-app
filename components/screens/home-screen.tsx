"use client";

import { useState } from "react";
import { RiBox3Line, RiMoneyDollarCircleLine } from "@remixicon/react";
import { useSession } from "@/components/app/session-guard";
import { ThemeSwitch } from "@/components/app/theme-switch";
import { Tab, TabList, Tabs } from "@/components/base/tabs/tabs";
import { formatDate } from "@/lib/format";
import { DemandStockTab } from "./dashboard/demand-stock-tab";
import { TransactionsPaymentsTab } from "./dashboard/transactions-payments-tab";

type DashboardTab = "demand" | "finance";

const TABS = {
  demand: {
    short: "Persediaan",
    full: "Permintaan dan Persediaan",
    icon: RiBox3Line,
    description: "Pantau ketersediaan stok, tren permintaan, dan prediksi kebutuhan restock.",
  },
  finance: {
    short: "Transaksi",
    full: "Transaksi dan Pembayaran",
    icon: RiMoneyDollarCircleLine,
    description: "Pantau tren transaksi, metode pembayaran, dan bon pelanggan yang belum lunas.",
  },
} as const;

function greetingFor(hour: number) {
  if (hour >= 4 && hour < 11) return "Selamat pagi";
  if (hour >= 11 && hour < 15) return "Selamat siang";
  if (hour >= 15 && hour < 18) return "Selamat sore";
  return "Selamat malam";
}

export function HomeScreen() {
  const { user } = useSession();
  const [tab, setTab] = useState<DashboardTab>("demand");

  const now = new Date();
  const firstName = user.name.trim().split(/\s+/)[0];
  const todayLabel = formatDate(now.toISOString(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="flex flex-col gap-4 pt-[max(env(safe-area-inset-top),0.75rem)] lg:gap-5 lg:pt-6">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="truncate text-title-2-semibold text-text-primary">
            {greetingFor(now.getHours())}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="truncate text-body-2-regular text-text-tertiary">{todayLabel}</p>
        </div>
        <ThemeSwitch className="shrink-0 lg:hidden" />
      </header>

      <Tabs selectedKey={tab} onSelectionChange={(key) => setTab(key as DashboardTab)} className="gap-0">
        <TabList aria-label="Kategori dashboard">
          {(Object.keys(TABS) as DashboardTab[]).map((id) => (
            <Tab key={id} id={id} icon={TABS[id].icon} className="flex-1 justify-center lg:flex-none">
              <span className="lg:hidden">{TABS[id].short}</span>
              <span className="hidden lg:inline">{TABS[id].full}</span>
            </Tab>
          ))}
        </TabList>
      </Tabs>

      <p className="hidden text-body-2-regular text-text-secondary lg:block">{TABS[tab].description}</p>

      {tab === "demand" ? <DemandStockTab /> : <TransactionsPaymentsTab />}
    </div>
  );
}
