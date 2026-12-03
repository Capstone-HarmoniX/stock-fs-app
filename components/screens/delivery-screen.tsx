"use client";

import { useMemo, useState } from "react";
import { RiCheckLine, RiTruckLine } from "@remixicon/react";
import type { Key } from "react-aria-components";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { Card, EmptyState, PageHeader, SectionTitle } from "@/components/app/ui";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Spinner } from "@/components/base/spinner/spinner";
import { DeliverDialog } from "@/components/screens/payment-dialogs";
import { listOrders, type ApiOrder } from "@/lib/api/orders";
import { listProducts, type ApiProduct } from "@/lib/api/products";
import { useApi } from "@/lib/api/use-api";
import { formatDate, formatDus, formatNumber, formatRupiah, relativeDay, todayISO } from "@/lib/format";

interface LoadRow {
  productId: string;
  name: string;
  need: number;
  stock: number;
}

const loadCol = columnHelper<LoadRow>();
const loadColumns = loadCol.columns([
  loadCol.accessor("name", { header: "Produk" }),
  loadCol.accessor("need", { header: "Dimuat (dus)", cell: (c) => <span className="text-body-semibold">{formatNumber(c.getValue())}</span>, meta: { align: "end" } }),
  loadCol.accessor("stock", { header: "Stok", cell: (c) => formatNumber(c.getValue()), meta: { align: "end" } }),
  loadCol.accessor((r) => r.stock - r.need, {
    id: "left",
    header: "Sisa",
    cell: (c) => (c.getValue() < 0 ? <Chip color="rose" variant="caption">kurang {-c.getValue()}</Chip> : formatNumber(c.getValue())),
    meta: { align: "end" },
  }),
]);

const orderCol = columnHelper<ApiOrder>();

export function DeliveryScreen() {
  const [delivering, setDelivering] = useState<ApiOrder | null>(null);

  const pendingApi = useApi((signal) => listOrders({ status: "dipesan", sort: "scheduledDeliveryDate", limit: 100 }, signal), []);
  const productsApi = useApi((signal) => listProducts({ limit: 100 }, signal), []);

  const pending = useMemo(() => pendingApi.data?.items ?? [], [pendingApi]);
  const stockById = useMemo(() => new Map((productsApi.data?.items ?? []).map((p: ApiProduct) => [p.productId, p.stockDus])), [productsApi]);

  const dates = useMemo(() => [...new Set(pending.map((o) => o.scheduledDeliveryDate ?? "tanpa-tanggal"))].sort(), [pending]);
  const today = todayISO();
  const [picked, setPicked] = useState<string | null>(null);
  const date = picked && dates.includes(picked) ? picked : (dates.find((d) => d !== "tanpa-tanggal" && d >= today) ?? dates[0]);

  const orders = useMemo(() => pending.filter((o) => (o.scheduledDeliveryDate ?? "tanpa-tanggal") === date), [pending, date]);

  const load = useMemo<LoadRow[]>(() => {
    const need = new Map<string, { name: string; n: number }>();
    for (const o of orders) {
      for (const i of o.items) {
        const cur = need.get(i.productId) ?? { name: i.productName, n: 0 };
        cur.n += i.qtyDus;
        need.set(i.productId, cur);
      }
    }
    return [...need].map(([productId, v]) => ({ productId, name: v.name, need: v.n, stock: stockById.get(productId) ?? 0 }));
  }, [orders, stockById]);

  const orderColumns = useMemo(() => {
    return orderCol.columns([
      orderCol.accessor("customerName", { header: "Toko", cell: (x) => <span className="text-body-medium text-text-primary">{x.getValue()}</span> }),
      orderCol.accessor("totalDus", { header: "Dus", cell: (x) => formatNumber(x.getValue()), meta: { align: "end" } }),
      orderCol.accessor("totalRp", { header: "Total", cell: (x) => formatRupiah(x.getValue()), meta: { align: "end" } }),
      orderCol.display({
        id: "action",
        header: "",
        cell: (x) => <DeliverButton order={x.row.original} stockById={stockById} onDeliver={setDelivering} />,
        meta: { align: "end" },
      }),
    ]);
  }, [stockById]);

  if ((pendingApi.loading && !pendingApi.data) || (productsApi.loading && !productsApi.data)) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Pengiriman" back="/pesanan" />
        <div className="flex justify-center py-16"><Spinner /></div>
      </div>
    );
  }

  const refreshAll = () => { pendingApi.refresh(); productsApi.refresh(); };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Pengiriman" subtitle={date && date !== "tanpa-tanggal" ? `${relativeDay(date)} · ${orders.length} pesanan` : "Tidak ada yang perlu dikirim"} back="/pesanan" />

      {dates.length === 0 ? (
        <EmptyState icon={RiTruckLine} title="Semua pesanan sudah dikirim" description="Pesanan baru akan muncul di sini sesuai tanggal kirimnya." />
      ) : (
        <>
          <div className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
            <SegmentedControl
              aria-label="Tanggal kirim"
              selectedKeys={new Set<Key>([date])}
              onSelectionChange={(k) => { const v = [...k][0]; if (v) setPicked(String(v)); }}
            >
              {dates.map((d) => (
                <SegmentedControlItem key={d} id={d}>
                  {d === "tanpa-tanggal" ? "Tanpa tanggal" : d < today ? `${formatDate(d)} · terlambat` : formatDate(d)}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="flex flex-col">
              <SectionTitle action={<span className="text-body-2-medium text-text-secondary">{formatDus(load.reduce((s, r) => s + r.need, 0))}</span>}>
                Daftar muat
              </SectionTitle>
              <DataTable
                label="Daftar muat"
                rows={load}
                columns={loadColumns}
                rowKey={(r) => r.productId}
                size="sm"
                defaultSort={[{ id: "need", desc: true }]}
                mobile={(r) => ({
                  title: r.name,
                  subtitle: `Stok ${formatDus(r.stock)}`,
                  trailing: r.need > r.stock
                    ? <Chip color="rose" variant="caption">{r.need} dus · kurang {r.need - r.stock}</Chip>
                    : <span className="text-headline-semibold text-text-primary tabular-nums">{r.need}</span>,
                })}
              />
            </div>

            <div className="flex flex-col">
              <SectionTitle>Toko tujuan</SectionTitle>
              <DataTable
                label="Pesanan untuk dikirim"
                rows={orders}
                columns={orderColumns}
                rowKey={(r) => r.orderId}
                defaultSort={[{ id: "customerName", desc: false }]}
                mobile={(r) => ({
                  title: r.customerName,
                  subtitle: `${formatDus(r.totalDus)} · ${formatRupiah(r.totalRp)}`,
                  trailing: <DeliverButton order={r} stockById={stockById} onDeliver={setDelivering} />,
                })}
              />
            </div>
          </div>

          <Card className="text-body-2-regular text-text-secondary">
            Tandai terkirim setelah barang diterima toko. Stok berkurang otomatis dan pembayaran dicatat lunas atau bon sesuai pilihan saat order.
          </Card>
        </>
      )}

      {delivering ? (
        <DeliverDialog
          orderId={delivering.orderId}
          customerName={delivering.customerName}
          totalDus={delivering.totalDus}
          totalRp={delivering.totalRp}
          paymentMethod={delivering.paymentMethod}
          isOpen={!!delivering}
          onOpenChange={(o) => { if (!o) setDelivering(null); }}
          onDelivered={refreshAll}
        />
      ) : null}
    </div>
  );
}

function DeliverButton({ order, stockById, onDeliver }: { order: ApiOrder; stockById: Map<string, number>; onDeliver: (o: ApiOrder) => void }) {
  const short = order.items.some((i) => i.qtyDus > (stockById.get(i.productId) ?? 0));
  return (
    <Button size="small" variant={short ? "secondary" : "primary"} leadingIcon={RiCheckLine} onClick={() => onDeliver(order)}>
      {short ? "Stok kurang" : "Terkirim"}
    </Button>
  );
}
