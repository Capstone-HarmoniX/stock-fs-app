"use client";

import { useState } from "react";
import { RiBox3Line, RiDatabase2Line, RiMoneyDollarCircleLine } from "@remixicon/react";
import { ThemeSwitch } from "@/components/app/theme-switch";
import { formatDate } from "@/lib/format";
import { cx } from "@/utils/cx";
import { DemandStockTab } from "./dashboard/demand-stock-tab";
import { TransactionsPaymentsTab } from "./dashboard/transactions-payments-tab";

type DashboardTab = "demand" | "finance";

export function HomeScreen() {
  const [tab, setTab] = useState<DashboardTab>("demand");
  const [demoMode, setDemoMode] = useState(false);

  const greeting = (() => {
    const h = new Date().getHours();
    return h < 11 ? "Selamat pagi" : h < 15 ? "Selamat siang" : h < 18 ? "Selamat sore" : "Selamat malam";
  })();

  const todayLabel = formatDate(new Date().toISOString(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const heading =
    tab === "demand"
      ? "Dashboard Monitoring Permintaan dan Persediaan Produk"
      : "Dashboard Monitoring Transaksi dan Pembayaran";

  const description =
    tab === "demand"
      ? "Pantau ketersediaan stok, analisis tren permintaan, dan prediksi kebutuhan restock untuk memastikan persediaan produk tetap optimal."
      : "Pantau tren transaksi, status bon pelanggan, dan metode pembayaran untuk memonitor aktivitas transaksi serta mengelola piutang toko.";

  return (
    <div className="flex flex-col gap-5 pt-2 lg:pt-4">
      {/* Header matching the 6 design screenshots */}
      <header className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-title-2-semibold text-text-primary">{greeting}</h1>
          <p className="text-body-2-regular text-text-secondary">{todayLabel}</p>
          <h2 className="mt-2 text-headline-semibold text-text-primary">{heading}</h2>
          <p className="text-body-2-regular text-text-secondary">{description}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setDemoMode((v) => !v)}
            aria-pressed={demoMode}
            className={cx(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-body-2-medium shadow-card transition-colors",
              demoMode
                ? "border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]"
                : "border-border-button-default bg-background-primary-default text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary",
            )}
          >
            <RiDatabase2Line className="size-4" aria-hidden />
            <span>{demoMode ? "Data Demo: Aktif" : "Data Demo"}</span>
          </button>
          <ThemeSwitch className="lg:hidden" />
        </div>
      </header>

      {/* Tab Bar */}
      <nav aria-label="Kategori Dashboard" className="flex items-center gap-6 border-b border-border-button-default">
        <button
          type="button"
          onClick={() => setTab("demand")}
          className={cx(
            "-mb-px flex cursor-pointer items-center gap-2 border-b-2 pb-2.5 text-body-2-medium transition-colors",
            tab === "demand"
              ? "border-[#2563EB] text-[#2563EB]"
              : "border-transparent text-text-secondary hover:text-text-primary",
          )}
        >
          <RiBox3Line className="size-4" aria-hidden />
          <span>Permintaan dan Persediaan</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("finance")}
          className={cx(
            "-mb-px flex cursor-pointer items-center gap-2 border-b-2 pb-2.5 text-body-2-medium transition-colors",
            tab === "finance"
              ? "border-[#2563EB] text-[#2563EB]"
              : "border-transparent text-text-secondary hover:text-text-primary",
          )}
        >
          <RiMoneyDollarCircleLine className="size-4" aria-hidden />
          <span>Transaksi dan Pembayaran</span>
        </button>
      </nav>

      {/* Active Tab Content */}
      {tab === "demand" ? <DemandStockTab demoMode={demoMode} /> : <TransactionsPaymentsTab demoMode={demoMode} />}
    </div>
  );
}
