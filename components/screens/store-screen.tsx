"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { RiAddLine, RiArchiveLine, RiDeleteBinLine, RiEditLine, RiInboxUnarchiveLine, RiPhoneLine, RiStore2Line, RiWallet3Line } from "@remixicon/react";
import { useShell } from "@/components/app/app-shell";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { Card, EmptyState, PageHeader, SectionTitle } from "@/components/app/ui";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { AlertDialog, ModalTrigger } from "@/components/base/modal/modal";
import { toast } from "@/components/base/toast/toast";
import { CustomerDrawer } from "@/components/screens/customers-screen";
import { PayDrawer } from "@/components/screens/payment-dialogs";
import { orderColumns, orderMobileRow, useOrderRows } from "@/components/screens/orders-screen";
import { formatDate, formatDateTime, formatRupiah } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";

interface PaymentRow {
  id: string;
  paidAt: string;
  amount: number;
  method: "cash" | "bon";
  orderDate: string;
}

const payCol = columnHelper<PaymentRow>();
const paymentColumns = payCol.columns([
  payCol.accessor("paidAt", { header: "Tanggal bayar", cell: (c) => formatDateTime(c.getValue()) }),
  payCol.accessor((r) => r.orderDate, { id: "order", header: "Untuk pesanan", cell: (c) => formatDate(c.getValue()) }),
  payCol.accessor("method", {
    header: "Metode",
    cell: (c) => c.getValue() === "cash"
      ? <Chip color="lime" variant="caption">Tunai</Chip>
      : <Chip color="blue" variant="caption">Bon</Chip>,
  }),
  payCol.accessor("amount", { header: "Jumlah", cell: (c) => <span className="text-body-semibold">{formatRupiah(c.getValue())}</span>, meta: { align: "end" } }),
]);

export function StoreScreen({ id }: { id: string }) {
  const { state, recordStorePayment, setStoreArchived, deleteStore } = useStore();
  const { store, outstanding } = useLookups();
  const { openNewOrder } = useShell();
  const router = useRouter();
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const s = store(id);
  const orders = useMemo(() => state.orders.filter((o) => o.storeId === id), [state.orders, id]);
  const rows = useOrderRows(orders);
  const paymentRows = useMemo<PaymentRow[]>(() => {
    const orderDate = new Map(state.orders.map((o) => [o.id, o.deliveryDate]));
    return state.payments
      .filter((p) => p.storeId === id)
      .flatMap((p) => p.entries.map((e) => ({ id: e.id, paidAt: e.paidAt, amount: e.amount, method: p.method, orderDate: orderDate.get(p.orderId) ?? "" })));
  }, [state.payments, state.orders, id]);
  const totalPaid = paymentRows.reduce((sum, r) => sum + r.amount, 0);

  if (!s) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Pelanggan" back="/pelanggan" />
        <EmptyState icon={RiStore2Line} title="Pelanggan tidak ditemukan" />
      </div>
    );
  }

  const owed = outstanding.get(id) ?? 0;
  const canDelete = orders.length === 0 && !state.payments.some((p) => p.storeId === id);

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
            <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`} dir="ltr" className="flex items-center gap-1.5 rounded-full bg-background-secondary-default px-3 py-1.5 text-body-2-medium text-text-primary outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring">
              <RiPhoneLine className="size-4" aria-hidden />
              {s.phone}
            </a>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button variant="secondary" leadingIcon={RiAddLine} onClick={() => openNewOrder(id)} disabled={!!s.archived} className="h-11">Pesanan baru</Button>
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
            onConfirm={() => {
              const r = setStoreArchived(id, !s.archived);
              if (r.ok) toast.success(s.archived ? "Pelanggan diaktifkan kembali" : "Pelanggan diarsipkan", { description: s.name });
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
              onConfirm={() => {
                const r = deleteStore(id);
                if (r.ok) {
                  toast.success("Pelanggan dihapus", { description: s.name });
                  router.push("/pelanggan");
                } else {
                  toast.error("Pelanggan tidak bisa dihapus", { description: r.error });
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
          rows={rows}
          columns={orderColumns}
          rowKey={(r) => r.order.id}
          rowHref={(r) => `/pesanan/${r.order.id}`}
          mobile={orderMobileRow}
          defaultSort={[{ id: "date", desc: true }]}
          pageSize={10}
          empty={<EmptyState icon={RiStore2Line} title="Belum ada pesanan dari toko ini" />}
        />
      </div>

      <div className="flex flex-col">
        <SectionTitle action={paymentRows.length ? <span className="text-body-2-medium text-text-secondary">Total {formatRupiah(totalPaid)}</span> : undefined}>
          Riwayat pembayaran
        </SectionTitle>
        <DataTable
          label={`Pembayaran ${s.name}`}
          rows={paymentRows}
          columns={paymentColumns}
          rowKey={(r) => r.id}
          size="sm"
          defaultSort={[{ id: "paidAt", desc: true }]}
          pageSize={10}
          mobile={(r) => ({
            title: formatRupiah(r.amount),
            subtitle: `${formatDateTime(r.paidAt)}${r.orderDate ? ` · pesanan ${formatDate(r.orderDate)}` : ""}`,
            trailing: r.method === "cash" ? <Chip color="lime" variant="caption">Tunai</Chip> : <Chip color="blue" variant="caption">Bon</Chip>,
          })}
          empty={<EmptyState icon={RiWallet3Line} title="Belum ada pembayaran" description="Pembayaran tunai saat pengiriman dan setoran bon akan tercatat di sini." />}
        />
      </div>

      <PayDrawer
        isOpen={paying}
        onOpenChange={setPaying}
        title="Terima bayaran bon"
        description="Dibayarkan ke nota bon terlama lebih dulu."
        remaining={owed}
        onPay={(amount) => recordStorePayment(id, amount)}
      />
      <CustomerDrawer isOpen={editing} onOpenChange={setEditing} store={s} />
    </div>
  );
}
