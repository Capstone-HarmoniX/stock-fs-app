"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RiAddLine, RiArchiveLine, RiDeleteBinLine, RiEditLine, RiInboxUnarchiveLine, RiPhoneLine, RiStore2Line, RiWallet3Line } from "@remixicon/react";
import { useShell } from "@/components/app/app-shell";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { Card, EmptyState, PageHeader, SectionTitle } from "@/components/app/ui";
import { Button } from "@/components/base/buttons/button";
import { AlertDialog, ModalTrigger } from "@/components/base/modal/modal";
import { Spinner } from "@/components/base/spinner/spinner";
import { toast } from "@/components/base/toast/toast";
import { CustomerDrawer } from "@/components/screens/customers-screen";
import { PayDrawer } from "@/components/screens/payment-dialogs";
import { ApiOrderStatusChip, ApiPaymentChip } from "@/components/screens/status";
import { ApiError } from "@/lib/api/client";
import { listOrders, type ApiOrder } from "@/lib/api/orders";
import { deleteStore, getStore, payStore, setStoreArchived } from "@/lib/api/stores";
import { useApi } from "@/lib/api/use-api";
import { formatDate, formatDus, formatRupiah } from "@/lib/format";

const col = columnHelper<ApiOrder>();
const orderColumns = col.columns([
  col.accessor((r) => r.scheduledDeliveryDate ?? r.orderDate, { id: "date", header: "Tanggal kirim", cell: (c) => formatDate(c.getValue()) }),
  col.accessor("totalDus", { id: "dus", header: "Dus", cell: (c) => c.getValue(), meta: { align: "end" } }),
  col.accessor("totalRp", { id: "total", header: "Total", cell: (c) => <span className="text-body-semibold">{formatRupiah(c.getValue())}</span>, meta: { align: "end" } }),
  col.display({
    id: "status",
    header: "Status",
    cell: (c) => (c.row.original.status === "dikirim" ? <ApiPaymentChip status={c.row.original.paymentStatus} remainingRp={c.row.original.remainingRp} /> : <ApiOrderStatusChip status={c.row.original.status} />),
  }),
]);

export function StoreScreen({ id }: { id: string }) {
  const { openNewOrder } = useShell();
  const router = useRouter();
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);

  const store = useApi((signal) => getStore(id, signal), [id]);
  const orders = useApi((signal) => listOrders({ storeId: id, limit: 100 }, signal), [id]);

  if (store.loading && !store.data) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Pelanggan" back="/pelanggan" />
        <div className="flex justify-center py-16"><Spinner /></div>
      </div>
    );
  }

  const s = store.data;
  if (!s) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Pelanggan" back="/pelanggan" />
        <EmptyState icon={RiStore2Line} title="Pelanggan tidak ditemukan" />
      </div>
    );
  }

  const orderRows = orders.data?.items ?? [];
  const canDelete = orderRows.length === 0;
  const owed = s.outstandingRp;

  const refreshAll = () => { store.refresh(); orders.refresh(); };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={s.name}
        subtitle={s.area || undefined}
        back="/pelanggan"
        actions={<Button size="small" variant="secondary" leadingIcon={RiEditLine} onClick={() => setEditing(true)}>Ubah</Button>}
      />

      <Card className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-body-2-regular text-text-secondary">Sisa bon</span>
            <span className="text-title-1-semibold text-text-primary tabular-nums">{formatRupiah(owed)}</span>
          </div>
          {s.phone ? (
            <a href={`tel:${s.phone}`} dir="ltr" className="flex items-center gap-1.5 rounded-full bg-background-secondary-default px-3 py-1.5 text-body-2-medium text-text-primary outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring">
              <RiPhoneLine className="size-4" aria-hidden />
              {s.phone}
            </a>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button variant="secondary" leadingIcon={RiAddLine} onClick={() => openNewOrder(id)} disabled={s.archived} className="h-11">Pesanan baru</Button>
          <Button leadingIcon={RiWallet3Line} onClick={() => setPaying(true)} disabled={owed === 0} className="h-11">Terima bayaran</Button>
        </div>
      </Card>

      <div className="flex justify-end gap-2">
        <ModalTrigger>
          <Button variant="ghost" size="small" leadingIcon={s.archived ? RiInboxUnarchiveLine : RiArchiveLine}>
            {s.archived ? "Aktifkan kembali" : "Arsipkan"}
          </Button>
          <AlertDialog
            variant={s.archived ? "default" : "danger"}
            title={s.archived ? "Aktifkan kembali pelanggan?" : "Arsipkan pelanggan?"}
            description={s.archived
              ? `${s.name} akan tampil lagi di daftar pelanggan dan bisa dipilih saat membuat pesanan.`
              : `${s.name} disembunyikan dari daftar aktif dan tidak bisa dipilih untuk pesanan baru. Riwayat pesanan dan bon tetap tersimpan.`}
            confirmLabel={s.archived ? "Aktifkan" : "Arsipkan"}
            cancelLabel="Batal"
            onConfirm={async () => {
              try {
                await setStoreArchived(id, !s.archived);
                toast.success(s.archived ? "Pelanggan diaktifkan kembali" : "Pelanggan diarsipkan", { description: s.name });
                refreshAll();
              } catch (err) {
                toast.error(err instanceof ApiError ? err.message : "Gagal memperbarui pelanggan");
              }
            }}
          />
        </ModalTrigger>
        {canDelete ? (
          <ModalTrigger>
            <Button variant="ghost" size="small" leadingIcon={RiDeleteBinLine} className="text-text-error-primary">Hapus</Button>
            <AlertDialog
              title="Hapus pelanggan?"
              description={`${s.name} akan dihapus permanen dan tidak bisa dikembalikan.`}
              confirmLabel="Hapus"
              cancelLabel="Batal"
              onConfirm={async () => {
                try {
                  await deleteStore(id);
                  toast.success("Pelanggan dihapus", { description: s.name });
                  router.push("/pelanggan");
                } catch (err) {
                  toast.error("Pelanggan tidak bisa dihapus", { description: err instanceof ApiError ? err.message : undefined });
                }
              }}
            />
          </ModalTrigger>
        ) : null}
      </div>

      <div className="flex flex-col">
        <SectionTitle>Riwayat pesanan</SectionTitle>
        <DataTable
          label={`Pesanan ${s.name}`}
          rows={orderRows}
          columns={orderColumns}
          rowKey={(r) => r.orderId}
          rowHref={(r) => `/pesanan/${r.orderId}`}
          defaultSort={[{ id: "date", desc: true }]}
          pageSize={10}
          mobile={(r) => ({
            title: formatDate(r.scheduledDeliveryDate ?? r.orderDate),
            subtitle: `${formatDus(r.totalDus)} · ${formatRupiah(r.totalRp)}`,
            trailing: r.status === "dikirim" ? <ApiPaymentChip status={r.paymentStatus} remainingRp={r.remainingRp} /> : <ApiOrderStatusChip status={r.status} />,
          })}
          empty={<EmptyState icon={RiStore2Line} title="Belum ada pesanan dari toko ini" />}
        />
      </div>

      <PayDrawer
        isOpen={paying}
        onOpenChange={setPaying}
        title="Terima bayaran bon"
        description="Dibayarkan ke nota bon terlama lebih dulu."
        remaining={owed}
        onPay={(amount) => payStore(id, amount)}
        onPaid={refreshAll}
      />
      <CustomerDrawer isOpen={editing} onOpenChange={setEditing} store={s} onSaved={refreshAll} />
    </div>
  );
}
