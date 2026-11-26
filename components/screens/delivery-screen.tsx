"use client";

import { useMemo, useState } from "react";
import { RiCheckLine, RiTruckLine } from "@remixicon/react";
import type { Key } from "react-aria-components";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { Card, EmptyState, PageHeader, SectionTitle } from "@/components/app/ui";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { DeliverDialog } from "@/components/screens/payment-dialogs";
import { shortagesFor } from "@/lib/domain";
import { formatDate, formatDus, formatNumber, formatRupiah, relativeDay, todayISO } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";
import type { Order } from "@/lib/types";
import { useOrderRows, type OrderRow } from "@/components/screens/orders-screen";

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

export function DeliveryScreen() {
  const { state } = useStore();
  const { stock, product } = useLookups();
  const [delivering, setDelivering] = useState<Order | null>(null);

  const pending = useMemo(() => state.orders.filter((o) => o.status === "confirmed"), [state.orders]);
  const dates = useMemo(() => [...new Set(pending.map((o) => o.deliveryDate))].sort(), [pending]);
  const today = todayISO();
  const [picked, setPicked] = useState<string | null>(null);
  const date = picked && dates.includes(picked) ? picked : (dates.find((d) => d >= today) ?? dates[0]);

  const orders = useMemo(() => pending.filter((o) => o.deliveryDate === date), [pending, date]);
  const rows = useOrderRows(orders);

  const load = useMemo<LoadRow[]>(() => {
    const need = new Map<string, number>();
    for (const o of orders) for (const i of o.items) need.set(i.productId, (need.get(i.productId) ?? 0) + i.qtyDus);
    return [...need].map(([productId, n]) => ({ productId, name: product(productId)?.name ?? "Produk", need: n, stock: stock.get(productId) ?? 0 }));
  }, [orders, product, stock]);

  const columns = useMemo(() => {
    const c = columnHelper<OrderRow>();
    return c.columns([
      c.accessor("storeName", { header: "Toko", cell: (x) => <span className="text-body-medium text-text-primary">{x.getValue()}</span> }),
      c.accessor("dus", { header: "Dus", cell: (x) => formatNumber(x.getValue()), meta: { align: "end" } }),
      c.accessor("total", { header: "Total", cell: (x) => formatRupiah(x.getValue()), meta: { align: "end" } }),
      c.display({
        id: "action",
        header: "",
        cell: (x) => <DeliverButton order={x.row.original.order} onDeliver={setDelivering} />,
        meta: { align: "end" },
      }),
    ]);
  }, []);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Pengiriman" subtitle={date ? `${relativeDay(date)} · ${orders.length} pesanan` : "Tidak ada yang perlu dikirim"} back="/pesanan" />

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
                  {d < today ? `${formatDate(d)} · terlambat` : formatDate(d)}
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
                rows={rows}
                columns={columns}
                rowKey={(r) => r.order.id}
                defaultSort={[{ id: "storeName", desc: false }]}
                mobile={(r) => ({
                  title: r.storeName,
                  subtitle: `${formatDus(r.dus)} · ${formatRupiah(r.total)}`,
                  trailing: <DeliverButton order={r.order} onDeliver={setDelivering} />,
                })}
              />
            </div>
          </div>

          <Card className="text-body-2-regular text-text-secondary">
            Tandai terkirim setelah barang diterima toko. Stok berkurang otomatis dan pembayaran dicatat lunas atau bon.
          </Card>
        </>
      )}

      <DeliverDialog order={delivering} isOpen={!!delivering} onOpenChange={(o) => { if (!o) setDelivering(null); }} />
    </div>
  );
}

function DeliverButton({ order, onDeliver }: { order: Order; onDeliver: (o: Order) => void }) {
  const { state } = useStore();
  const short = shortagesFor(state, order).length > 0;
  return (
    <Button size="small" variant={short ? "secondary" : "primary"} leadingIcon={RiCheckLine} onClick={() => onDeliver(order)}>
      {short ? "Stok kurang" : "Terkirim"}
    </Button>
  );
}
