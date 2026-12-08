"use client";

import Link from "next/link";
import { useMemo } from "react";
import { RiAlertLine, RiArrowRightSLine, RiBox3Line, RiLineChartLine, RiShoppingCart2Line, RiSparkling2Line, RiTruckLine, RiWallet3Line } from "@remixicon/react";
import { StatCards, type Stat } from "@/components/application/dashboard/stat-cards";
import { Chip } from "@/components/base/badges/chip";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { Card, DashboardSkeleton, IconTile, List, ListRow, PageHeader, SectionTitle } from "@/components/app/ui";
import { SalesChart, type WeekPoint } from "@/components/screens/sales-chart";
import { getDashboardSummary, getStockPredictions } from "@/lib/api/dashboard";
import { useApi } from "@/lib/api/use-api";
import { formatDate, formatDus, formatRupiahShort, relativeDay } from "@/lib/format";

function pctDelta(now: number, before: number): Pick<Stat, "delta" | "deltaColor"> {
  if (before === 0) return { delta: now > 0 ? "baru" : "0%", deltaColor: "neutral" };
  const p = Math.round(((now - before) / before) * 100);
  return { delta: `${p > 0 ? "+" : ""}${p}%`, deltaColor: p > 0 ? "lime" : p < 0 ? "rose" : "neutral" };
}

export function HomeScreen() {
  const { data, loading, error, refresh } = useApi((signal) => getDashboardSummary(signal), []);
  // Predictions can take up to 15s and may be down (code 19); load them separately.
  const forecast = useApi((signal) => getStockPredictions(7, signal), []);

  const greeting = (() => {
    const h = new Date().getHours();
    return h < 11 ? "Selamat pagi" : h < 15 ? "Selamat siang" : h < 18 ? "Selamat sore" : "Selamat malam";
  })();

  const weeks = useMemo<WeekPoint[]>(
    () => (data?.weeklySalesRp ?? []).map((w) => ({ label: formatDate(w.weekStart, { day: "numeric", month: "short" }), total: w.totalRp, current: w.current })),
    [data],
  );

  const todayLabel = formatDate(new Date().toISOString(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  if (loading && !data) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={greeting} subtitle={todayLabel} />
        <DashboardSkeleton />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={greeting} subtitle={todayLabel} />
        <Card className="flex flex-col items-center gap-3 py-10 text-center">
          <p className="text-body-regular text-text-secondary">{error ?? "Gagal memuat ringkasan."}</p>
          <button type="button" onClick={refresh} className="text-body-medium text-text-accent">Coba lagi</button>
        </Card>
      </div>
    );
  }

  const habisCount = data.lowStock.filter((p) => p.stockStatus === "habis").length;

  const stats: Stat[] = [
    { icon: RiShoppingCart2Line, label: "Penjualan 7 hari", value: formatRupiahShort(data.salesLast7DaysRp), ...pctDelta(data.salesLast7DaysRp, data.salesPrev7DaysRp) },
    { icon: RiWallet3Line, label: "Bon belum lunas", value: formatRupiahShort(data.totalBonRp), delta: `${data.bonStoreCount} toko`, deltaColor: data.totalBonRp > 0 ? "rose" : "neutral" },
    { icon: RiBox3Line, label: "Total stok", value: formatDus(data.totalStockDus), delta: `${data.productCount} produk`, deltaColor: "neutral" },
    { icon: RiAlertLine, label: "Stok perlu diperhatikan", value: `${data.lowStockCount} produk`, delta: habisCount ? `${habisCount} habis` : data.lowStockCount ? "cek" : "aman", deltaColor: data.lowStockCount ? "rose" : "lime" },
  ];

  const nextOrders = data.nextDelivery?.orders ?? [];
  const nextDus = nextOrders.reduce((s, o) => s + o.totalDus, 0);
  const weekTotal = weeks.reduce((s, w) => s + w.total, 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={greeting} subtitle={todayLabel} />

      <StatCards stats={stats} />

      <Card className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <IconTile icon={RiTruckLine} />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-body-2-regular text-text-secondary">Pengiriman berikutnya</span>
            {data.nextDelivery ? (
              <span className="text-headline-semibold text-text-primary">
                {relativeDay(data.nextDelivery.date)} · {formatDate(data.nextDelivery.date, { weekday: "long", day: "numeric", month: "short" })}
              </span>
            ) : (
              <span className="text-headline-semibold text-text-primary">Belum ada jadwal</span>
            )}
          </div>
          {data.overdueDeliveries ? <Chip color="rose" variant="caption">{data.overdueDeliveries} terlambat</Chip> : null}
        </div>
        {data.nextDelivery ? (
          <p className="text-body-regular text-text-secondary">
            {nextOrders.length} pesanan · {formatDus(nextDus)} ·{" "}
            {nextOrders.slice(0, 3).map((o) => o.customerName).join(", ")}
            {nextOrders.length > 3 ? `, +${nextOrders.length - 3} lagi` : ""}
          </p>
        ) : null}
        <Link href="/pengiriman" className="flex items-center justify-between rounded-xl bg-background-secondary-default px-3 py-2.5 text-body-medium text-text-primary outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring">
          Lihat daftar muat & tandai terkirim
          <RiArrowRightSLine className="size-5 text-foreground-icon-secondary rtl:-scale-x-100" aria-hidden />
        </Link>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <div className="flex flex-col">
              <span className="text-body-2-regular text-text-secondary">Penjualan 6 minggu terakhir</span>
              <span className="text-title-3-semibold text-text-primary tabular-nums">{formatRupiahShort(weekTotal)}</span>
            </div>
            <RiLineChartLine className="size-5 text-foreground-icon-tertiary" aria-hidden />
          </div>
          <SalesChart data={weeks} />
        </Card>

        <div className="flex flex-col">
          <SectionTitle action={<Link href="/stok" className="text-body-2-medium text-text-secondary hover:text-text-primary">Semua stok</Link>}>
            Stok menipis & habis
          </SectionTitle>
          {data.lowStock.length === 0 ? (
            <Card><p className="text-body-regular text-text-secondary">Semua produk di atas stok minimum.</p></Card>
          ) : (
            <List>
              {data.lowStock.slice(0, 5).map((p) => (
                <ListRow
                  key={p.productId}
                  href={`/stok/${p.productId}`}
                  title={p.name}
                  subtitle={`Minimum ${formatDus(p.minStockDus)}`}
                  trailing={p.stockStatus === "habis"
                    ? <Chip color="rose" variant="caption">Habis</Chip>
                    : <Chip color="orange" variant="caption">{formatDus(p.stockDus)}</Chip>}
                />
              ))}
            </List>
          )}
        </div>
      </div>

      <div className="flex flex-col">
        <SectionTitle>Perkiraan kebutuhan stok</SectionTitle>
        <Card className="flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <IconTile icon={RiSparkling2Line} />
            <p className="text-body-2-regular text-text-secondary">Perkiraan kebutuhan 7 hari ke depan dari model.</p>
          </div>
          {forecast.loading && !forecast.data ? (
            <div aria-busy="true" aria-label="Memuat perkiraan" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}
            </div>
          ) : forecast.error || !forecast.data ? (
            <p className="text-body-2-regular text-text-tertiary">Prediksi belum tersedia.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {forecast.data.predictions.slice(0, 4).map((f) => {
                const short = f.currentStockDus < f.predictedDemandDus;
                return (
                  <li key={f.productId} className="flex flex-col gap-1 rounded-2xl bg-background-secondary-default p-3">
                    <span className="truncate text-body-2-medium text-text-primary">{f.productName}</span>
                    <span className="text-title-3-semibold text-text-primary tabular-nums">{formatDus(f.predictedDemandDus)}</span>
                    <span className={short ? "text-caption-1-medium text-text-error-primary" : "text-caption-1-regular text-text-tertiary"}>
                      {short ? `Stok ${f.currentStockDus}, perlu tambah ${f.recommendedRestockDus}` : `Stok ${formatDus(f.currentStockDus)}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
