"use client";

import { useEffect, useState } from "react";
import { RiAddLine, RiFileList3Line, RiSearchLine, RiTruckLine, RiUpload2Line } from "@remixicon/react";
import { useRouter } from "next/navigation";
import { useShell } from "@/components/app/app-shell";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { ImportDrawer } from "@/components/app/import-drawer";
import { useSession } from "@/components/app/session-guard";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/app/ui";
import { Button } from "@/components/base/buttons/button";
import { SearchField } from "@/components/base/search-field/search-field";
import { Tab, TabList, Tabs } from "@/components/base/tabs/tabs";
import { ApiOrderStatusChip, ApiPaymentChip } from "@/components/screens/status";
import { listOrders, type ApiOrder, type OrderStatus } from "@/lib/api/orders";
import { useApi } from "@/lib/api/use-api";
import { formatDate, formatDus, formatNumber, formatRupiah } from "@/lib/format";

const col = columnHelper<ApiOrder>();
const columns = col.columns([
  col.accessor("customerName", { header: "Toko", cell: (c) => <span className="text-body-medium text-text-primary">{c.getValue()}</span> }),
  col.accessor((r) => r.scheduledDeliveryDate ?? r.orderDate, { id: "date", header: "Tanggal kirim", cell: (c) => formatDate(c.getValue()) }),
  col.accessor((r) => r.items.length, { id: "items", header: "Produk", cell: (c) => formatNumber(c.getValue()), meta: { align: "end" } }),
  col.accessor("totalDus", { id: "dus", header: "Dus", cell: (c) => formatNumber(c.getValue()), meta: { align: "end" } }),
  col.accessor("totalRp", { id: "total", header: "Total", cell: (c) => <span className="text-body-semibold">{formatRupiah(c.getValue())}</span>, meta: { align: "end" } }),
  col.display({
    id: "status",
    header: "Status",
    cell: (c) => (c.row.original.status === "dikirim" ? <ApiPaymentChip status={c.row.original.paymentStatus} remainingRp={c.row.original.remainingRp} /> : <ApiOrderStatusChip status={c.row.original.status} />),
  }),
]);

const TAB_TO_STATUS: Record<"belum" | "terkirim" | "batal", OrderStatus> = {
  belum: "dipesan",
  terkirim: "dikirim",
  batal: "dibatalkan",
};

export function OrdersScreen() {
  const isOwner = useSession().user.role === "owner";
  const { openNewOrder } = useShell();
  const router = useRouter();
  const [tab, setTab] = useState<"belum" | "terkirim" | "batal">("belum");
  const [importing, setImporting] = useState(false);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const status = TAB_TO_STATUS[tab];
  const { data, loading, error, refresh } = useApi(
    (signal) =>
      listOrders(
        { status, customerName: debounced || undefined, sort: status === "dipesan" ? "scheduledDeliveryDate" : "orderDate", limit: 50 },
        signal,
      ),
    [status, debounced],
  );
  // Tab counts come from tiny per-status queries (limit=1, read `total`).
  const counts = useApi(
    async () => {
      // Sequential: the transaction pooler stalls on parallel queries from one request.
      const belum = await listOrders({ status: "dipesan", limit: 1 });
      const terkirim = await listOrders({ status: "dikirim", limit: 1 });
      const batal = await listOrders({ status: "dibatalkan", limit: 1 });
      return { belum: belum.total, terkirim: terkirim.total, batal: batal.total };
    },
    [],
  );

  const rows = data?.items ?? [];
  const c = counts.data ?? { belum: 0, terkirim: 0, batal: 0 };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Pesanan"
        subtitle={`${c.belum} menunggu dikirim`}
        actions={
          <>
            {isOwner ? (
              <Button size="small" variant="secondary" leadingIcon={RiUpload2Line} onClick={() => setImporting(true)}>Unggah</Button>
            ) : null}
            <Button size="small" variant="secondary" leadingIcon={RiTruckLine} onClick={() => router.push("/pengiriman")}>Kirim</Button>
            <Button size="small" leadingIcon={RiAddLine} onClick={() => openNewOrder()} className="hidden lg:inline-flex">Pesanan baru</Button>
          </>
        }
      />

      <Tabs selectedKey={tab} onSelectionChange={(k) => setTab(k as typeof tab)}>
        <TabList aria-label="Status pesanan">
          <Tab id="belum" count={c.belum}>Belum dikirim</Tab>
          <Tab id="terkirim" count={c.terkirim}>Terkirim</Tab>
          <Tab id="batal" count={c.batal}>Batal</Tab>
        </TabList>
      </Tabs>

      <SearchField aria-label="Cari toko" placeholder="Cari nama toko" value={query} onChange={setQuery} clearLabel="Hapus" icon={RiSearchLine} className="sm:max-w-xs" />

      {error ? (
        <EmptyState icon={RiFileList3Line} title="Gagal memuat pesanan" description={error} action={<button type="button" onClick={refresh} className="text-body-medium text-text-accent">Coba lagi</button>} />
      ) : loading && !data ? (
        <ListSkeleton />
      ) : (
        <DataTable
          key={tab}
          label="Daftar pesanan"
          rows={rows}
          columns={columns}
          rowKey={(r) => r.orderId}
          rowHref={(r) => `/pesanan/${r.orderId}`}
          defaultSort={[{ id: "date", desc: tab !== "belum" }]}
          mobile={(r) => ({
            title: r.customerName,
            subtitle: `Kirim ${formatDate(r.scheduledDeliveryDate ?? r.orderDate)} · ${formatDus(r.totalDus)} · ${r.items.length} produk`,
            trailing: (
              <>
                <span className="text-body-semibold text-text-primary tabular-nums">{formatRupiah(r.totalRp)}</span>
                {r.status === "dikirim" ? <ApiPaymentChip status={r.paymentStatus} remainingRp={r.remainingRp} /> : <ApiOrderStatusChip status={r.status} />}
              </>
            ),
          })}
          empty={
            <EmptyState
              icon={RiFileList3Line}
              title={debounced ? "Tidak ada yang cocok" : "Belum ada pesanan di sini"}
              action={tab === "belum" && !debounced ? <Button leadingIcon={RiAddLine} onClick={() => openNewOrder()}>Catat pesanan</Button> : undefined}
            />
          }
        />
      )}

      <ImportDrawer
        entity="orders"
        isOpen={importing}
        onOpenChange={setImporting}
        onImported={() => {
          refresh();
          counts.refresh();
        }}
      />
    </div>
  );
}
