"use client";

import { useMemo, useState } from "react";
import { RiAddLine, RiFileList3Line, RiSearchLine, RiTruckLine } from "@remixicon/react";
import { useRouter } from "next/navigation";
import { useShell } from "@/components/app/app-shell";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { EmptyState, PageHeader } from "@/components/app/ui";
import { Button } from "@/components/base/buttons/button";
import { SearchField } from "@/components/base/search-field/search-field";
import { Tab, TabList, Tabs } from "@/components/base/tabs/tabs";
import { OrderStatusChip, PaymentChip } from "@/components/screens/status";
import { orderDus, orderTotal } from "@/lib/domain";
import { formatDate, formatDus, formatNumber, formatRupiah } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";
import type { Order, OrderStatus, Payment } from "@/lib/types";

export interface OrderRow {
  order: Order;
  storeName: string;
  dus: number;
  total: number;
  payment?: Payment;
}

const col = columnHelper<OrderRow>();
export const orderColumns = col.columns([
  col.accessor("storeName", { header: "Toko", cell: (c) => <span className="text-body-medium text-text-primary">{c.getValue()}</span> }),
  col.accessor((r) => r.order.deliveryDate, { id: "date", header: "Tanggal kirim", cell: (c) => formatDate(c.getValue()) }),
  col.accessor((r) => r.order.items.length, { id: "items", header: "Produk", cell: (c) => formatNumber(c.getValue()), meta: { align: "end" } }),
  col.accessor("dus", { header: "Dus", cell: (c) => formatNumber(c.getValue()), meta: { align: "end" } }),
  col.accessor("total", { header: "Total", cell: (c) => <span className="text-body-semibold">{formatRupiah(c.getValue())}</span>, meta: { align: "end" } }),
  col.display({
    id: "status",
    header: "Status",
    cell: (c) => (c.row.original.order.status === "delivered" ? <PaymentChip payment={c.row.original.payment} /> : <OrderStatusChip status={c.row.original.order.status} />),
  }),
]);

export function orderMobileRow(r: OrderRow) {
  return {
    title: r.storeName,
    subtitle: `Kirim ${formatDate(r.order.deliveryDate)} · ${formatDus(r.dus)} · ${r.order.items.length} produk`,
    trailing: (
      <>
        <span className="text-body-semibold text-text-primary tabular-nums">{formatRupiah(r.total)}</span>
        {r.order.status === "delivered" ? <PaymentChip payment={r.payment} /> : <OrderStatusChip status={r.order.status} />}
      </>
    ),
  };
}

export function useOrderRows(orders: Order[]): OrderRow[] {
  const { store, paymentFor } = useLookups();
  return useMemo(
    () => orders.map((o) => ({ order: o, storeName: store(o.storeId)?.name ?? "Toko", dus: orderDus(o), total: orderTotal(o), payment: paymentFor(o.id) })),
    [orders, store, paymentFor],
  );
}

export function OrdersScreen() {
  const { state } = useStore();
  const { openNewOrder } = useShell();
  const router = useRouter();
  const [tab, setTab] = useState<OrderStatus>("confirmed");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    const c: Record<OrderStatus, number> = { confirmed: 0, delivered: 0, cancelled: 0 };
    for (const o of state.orders) c[o.status]++;
    return c;
  }, [state.orders]);

  const all = useOrderRows(state.orders);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((r) => r.order.status === tab).filter((r) => !q || r.storeName.toLowerCase().includes(q));
  }, [all, tab, query]);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Pesanan"
        subtitle={`${counts.confirmed} menunggu dikirim`}
        actions={
          <>
            <Button size="small" variant="secondary" leadingIcon={RiTruckLine} onClick={() => router.push("/pengiriman")}>Kirim</Button>
            <Button size="small" leadingIcon={RiAddLine} onClick={() => openNewOrder()} className="hidden lg:inline-flex">Pesanan baru</Button>
          </>
        }
      />

      <Tabs selectedKey={tab} onSelectionChange={(k) => setTab(k as OrderStatus)}>
        <TabList aria-label="Status pesanan">
          <Tab id="confirmed" count={counts.confirmed}>Belum dikirim</Tab>
          <Tab id="delivered" count={counts.delivered}>Terkirim</Tab>
          <Tab id="cancelled" count={counts.cancelled}>Batal</Tab>
        </TabList>
      </Tabs>

      <SearchField aria-label="Cari toko" placeholder="Cari nama toko" value={query} onChange={setQuery} clearLabel="Hapus" icon={RiSearchLine} className="sm:max-w-xs" />

      <DataTable
        key={tab}
        label="Daftar pesanan"
        rows={rows}
        columns={orderColumns}
        rowKey={(r) => r.order.id}
        rowHref={(r) => `/pesanan/${r.order.id}`}
        mobile={orderMobileRow}
        defaultSort={[{ id: "date", desc: tab !== "confirmed" }]}
        empty={
          <EmptyState
            icon={RiFileList3Line}
            title={query ? "Tidak ada yang cocok" : "Belum ada pesanan di sini"}
            action={tab === "confirmed" && !query ? <Button leadingIcon={RiAddLine} onClick={() => openNewOrder()}>Catat pesanan</Button> : undefined}
          />
        }
      />
    </div>
  );
}
