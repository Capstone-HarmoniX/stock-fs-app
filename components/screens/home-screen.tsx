"use client";

import Link from "next/link";
import { useMemo } from "react";
import { RiAlertLine, RiArrowRightSLine, RiBox3Line, RiLineChartLine, RiRefreshLine, RiShoppingCart2Line, RiSparkling2Line, RiTruckLine, RiWallet3Line } from "@remixicon/react";
import { StatCards, type Stat } from "@/components/application/dashboard/stat-cards";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { AlertDialog, ModalTrigger } from "@/components/base/modal/modal";
import { toast } from "@/components/base/toast/toast";
import { Card, IconTile, List, ListRow, PageHeader, SectionTitle } from "@/components/app/ui";
import { SalesChart, type WeekPoint } from "@/components/screens/sales-chart";
import { lowStockProducts, orderDus, orderTotal, stockStatus, totalOutstanding } from "@/lib/domain";
import { formatDate, formatDus, formatRupiahShort, relativeDay, toISODate, todayISO } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";

function mondayOf(d: Date) {
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}

function pctDelta(now: number, before: number): Pick<Stat, "delta" | "deltaColor"> {
  if (before === 0) return { delta: now > 0 ? "baru" : "0%", deltaColor: "neutral" };
  const p = Math.round(((now - before) / before) * 100);
  return { delta: `${p > 0 ? "+" : ""}${p}%`, deltaColor: p > 0 ? "lime" : p < 0 ? "rose" : "neutral" };
}

export function HomeScreen() {
  const { state, ready, resetDemo } = useStore();
  const { stock, store } = useLookups();

  const data = useMemo(() => {
    const today = new Date();
    const thisMonday = mondayOf(today);
    const weeks: WeekPoint[] = [];
    for (let i = 5; i >= 0; i--) {
      const start = new Date(thisMonday);
      start.setDate(start.getDate() - 7 * i);
      weeks.push({ label: formatDate(toISODate(start), { day: "numeric", month: "short" }), total: 0, current: i === 0 });
    }
    const firstMonday = new Date(thisMonday);
    firstMonday.setDate(firstMonday.getDate() - 35);
    for (const o of state.orders) {
      if (o.status !== "delivered" || !o.deliveredAt) continue;
      const idx = Math.floor((mondayOf(new Date(o.deliveredAt)).getTime() - firstMonday.getTime()) / (7 * 86_400_000));
      if (idx >= 0 && idx < 6) weeks[idx].total += orderTotal(o);
    }

    const dayMs = 86_400_000;
    let last7 = 0;
    let prev7 = 0;
    for (const o of state.orders) {
      if (o.status !== "delivered" || !o.deliveredAt) continue;
      const age = today.getTime() - new Date(o.deliveredAt).getTime();
      if (age < 7 * dayMs) last7 += orderTotal(o);
      else if (age < 14 * dayMs) prev7 += orderTotal(o);
    }

    const upcoming = state.orders
      .filter((o) => o.status === "confirmed" && o.deliveryDate >= todayISO())
      .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
    const nextDate = upcoming[0]?.deliveryDate;
    const nextOrders = upcoming.filter((o) => o.deliveryDate === nextDate);
    const overdue = state.orders.filter((o) => o.status === "confirmed" && o.deliveryDate < todayISO()).length;

    // Placeholder until the ML service is connected: 4-week average dus per delivery day.
    const fourWeeksAgo = new Date(thisMonday);
    fourWeeksAgo.setDate(fourWeeksAgo.getDate() - 28);
    const sold = new Map<string, number>();
    for (const m of state.movements) {
      if (m.type === "delivery" && new Date(m.createdAt) >= fourWeeksAgo) sold.set(m.productId, (sold.get(m.productId) ?? 0) - m.qtyDus);
    }
    const forecast = state.products
      .map((p) => ({ product: p, perDelivery: Math.ceil((sold.get(p.id) ?? 0) / 8), stock: stock.get(p.id) ?? 0 }))
      .sort((a, b) => b.perDelivery - a.perDelivery)
      .slice(0, 4);

    return {
      weeks,
      last7,
      prev7,
      nextDate,
      nextOrders,
      overdue,
      forecast,
      low: lowStockProducts(state),
      empty: state.products.filter((p) => (stock.get(p.id) ?? 0) === 0),
      totalStock: [...stock.values()].reduce((a, b) => a + b, 0),
      outstanding: totalOutstanding(state),
      bonStores: new Set(state.payments.filter((p) => p.entries.reduce((s, e) => s + e.amount, 0) < p.amount).map((p) => p.storeId)).size,
    };
  }, [state, stock]);


  const menipis = data.low.filter((p) => (stock.get(p.id) ?? 0) > 0);

  const stats: Stat[] = [
    { icon: RiShoppingCart2Line, label: "Penjualan 7 hari", value: formatRupiahShort(data.last7), ...pctDelta(data.last7, data.prev7) },
    { icon: RiWallet3Line, label: "Bon belum lunas", value: formatRupiahShort(data.outstanding), delta: `${data.bonStores} toko`, deltaColor: data.outstanding > 0 ? "rose" : "neutral" },
    { icon: RiBox3Line, label: "Total stok", value: formatDus(data.totalStock), delta: `${state.products.length} produk`, deltaColor: "neutral" },
    { icon: RiAlertLine, label: "Stok perlu diperhatikan", value: `${data.low.length} produk`, delta: data.empty.length ? `${data.empty.length} habis` : menipis.length ? "cek" : "aman", deltaColor: data.low.length ? "rose" : "lime" },
  ];

  const greeting = (() => {
    const h = new Date().getHours();
    return h < 11 ? "Selamat pagi" : h < 15 ? "Selamat siang" : h < 18 ? "Selamat sore" : "Selamat malam";
  })();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={greeting} subtitle={formatDate(todayISO(), { weekday: "long", day: "numeric", month: "long", year: "numeric" })} />

      <StatCards stats={stats} />

      <Card className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <IconTile icon={RiTruckLine} />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-body-2-regular text-text-secondary">Pengiriman berikutnya</span>
            {data.nextDate ? (
              <span className="text-headline-semibold text-text-primary">
                {relativeDay(data.nextDate)} · {formatDate(data.nextDate, { weekday: "long", day: "numeric", month: "short" })}
              </span>
            ) : (
              <span className="text-headline-semibold text-text-primary">Belum ada jadwal</span>
            )}
          </div>
          {data.overdue ? <Chip color="rose" variant="caption">{data.overdue} terlambat</Chip> : null}
        </div>
        {data.nextDate ? (
          <p className="text-body-regular text-text-secondary">
            {data.nextOrders.length} pesanan · {formatDus(data.nextOrders.reduce((s, o) => s + orderDus(o), 0))} ·{" "}
            {data.nextOrders.slice(0, 3).map((o) => store(o.storeId)?.name).join(", ")}
            {data.nextOrders.length > 3 ? `, +${data.nextOrders.length - 3} lagi` : ""}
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
              <span className="text-title-3-semibold text-text-primary tabular-nums">{formatRupiahShort(data.weeks.reduce((s, w) => s + w.total, 0))}</span>
            </div>
            <RiLineChartLine className="size-5 text-foreground-icon-tertiary" aria-hidden />
          </div>
          {ready ? <SalesChart data={data.weeks} /> : <div className="h-48" />}
        </Card>

        <div className="flex flex-col">
          <SectionTitle action={<Link href="/stok" className="text-body-2-medium text-text-secondary hover:text-text-primary">Semua stok</Link>}>
            Stok menipis & habis
          </SectionTitle>
          {data.low.length === 0 ? (
            <Card><p className="text-body-regular text-text-secondary">Semua produk di atas stok minimum.</p></Card>
          ) : (
            <List>
              {data.low.slice(0, 5).map((p) => {
                const n = stock.get(p.id) ?? 0;
                return (
                  <ListRow
                    key={p.id}
                    href={`/stok/${p.id}`}
                    title={p.name}
                    subtitle={`Minimum ${formatDus(p.minStockDus)}`}
                    trailing={stockStatus(n, p.minStockDus) === "habis"
                      ? <Chip color="rose" variant="caption">Habis</Chip>
                      : <Chip color="orange" variant="caption">{formatDus(n)}</Chip>}
                  />
                );
              })}
            </List>
          )}
        </div>
      </div>

      <div className="flex flex-col">
        <SectionTitle action={<Chip color="purple" variant="caption">Demo</Chip>}>Perkiraan kebutuhan stok</SectionTitle>
        <Card className="flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <IconTile icon={RiSparkling2Line} />
            <p className="text-body-2-regular text-text-secondary">
              Sementara memakai rata-rata 4 minggu per hari kirim. Hasil model ML dari layanan FastAPI akan tampil di sini setelah terhubung.
            </p>
          </div>
          <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {data.forecast.map((f) => {
              const short = f.stock < f.perDelivery;
              return (
                <li key={f.product.id} className="flex flex-col gap-1 rounded-2xl bg-background-secondary-default p-3">
                  <span className="truncate text-body-2-medium text-text-primary">{f.product.name}</span>
                  <span className="text-title-3-semibold text-text-primary tabular-nums">{formatDus(f.perDelivery)}</span>
                  <span className={short ? "text-caption-1-medium text-text-error-primary" : "text-caption-1-regular text-text-tertiary"}>
                    {short ? `Stok ${f.stock}, perlu tambah` : `Stok ${formatDus(f.stock)}`}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <div className="flex justify-center pt-2">
        <ModalTrigger>
          <Button variant="ghost" size="small" leadingIcon={RiRefreshLine}>Atur ulang data demo</Button>
          <AlertDialog
            title="Atur ulang data demo?"
            description="Semua perubahan yang Anda buat di perangkat ini akan diganti dengan data contoh."
            confirmLabel="Atur ulang"
            cancelLabel="Batal"
            onConfirm={() => { resetDemo(); toast.success("Data demo dipulihkan"); }}
          />
        </ModalTrigger>
      </div>
    </div>
  );
}

