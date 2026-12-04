"use client";

import { useState } from "react";
import { RiArrowGoBackLine, RiCheckLine, RiCloseLine, RiEditLine, RiFileList3Line, RiWallet3Line } from "@remixicon/react";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { EditOrderDrawer } from "@/components/app/edit-order-drawer";
import { Card, EmptyState, ListRow, PageHeader, SectionTitle } from "@/components/app/ui";
import { Button } from "@/components/base/buttons/button";
import { AlertDialog, ModalTrigger } from "@/components/base/modal/modal";
import { Spinner } from "@/components/base/spinner/spinner";
import { toast } from "@/components/base/toast/toast";
import { useSession } from "@/components/app/session-guard";
import { DeliverDialog, PayDrawer, ReversePaymentDialog } from "@/components/screens/payment-dialogs";
import { ApiOrderStatusChip, ApiPaymentChip } from "@/components/screens/status";
import { ApiError } from "@/lib/api/client";
import { cancelOrder, getOrder, payOrder, reopenOrder, revertDelivery, settleOrder, type ApiOrderItem, type ApiOrderPayment } from "@/lib/api/orders";
import { useApi } from "@/lib/api/use-api";
import { formatDate, formatDus, formatRupiah } from "@/lib/format";

const itemCol = columnHelper<ApiOrderItem>();
const itemColumns = itemCol.columns([
  itemCol.accessor("productName", { header: "Produk" }),
  itemCol.accessor("qtyDus", { header: "Dus", meta: { align: "end" } }),
  itemCol.accessor("pricePerDusRp", { header: "Harga/dus", cell: (c) => formatRupiah(c.getValue()), meta: { align: "end" } }),
  itemCol.accessor("subtotalRp", { header: "Subtotal", cell: (c) => <span className="text-body-semibold">{formatRupiah(c.getValue())}</span>, meta: { align: "end" } }),
]);

export function OrderScreen({ id }: { id: string }) {
  const [delivering, setDelivering] = useState(false);
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  // Entry being reversed: a payment id, "all", or null (dialog closed).
  const [reversing, setReversing] = useState<string | null>(null);
  const { user } = useSession();

  const order = useApi((signal) => getOrder(id, signal), [id]);

  if (order.loading && !order.data) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Pesanan" back="/pesanan" />
        <div className="flex justify-center py-16"><Spinner /></div>
      </div>
    );
  }

  const o = order.data;
  if (!o) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Pesanan" back="/pesanan" />
        <EmptyState icon={RiFileList3Line} title="Pesanan tidak ditemukan" />
      </div>
    );
  }

  const refresh = order.refresh;
  const left = o.remainingRp;
  const isBon = o.paymentMethod === "bon";
  // The bill exists from order time; it can be paid once not fully covered.
  const canPay = left > 0 && o.status !== "dibatalkan";
  // Only the owner can undo a payment (e.g. a wrong "Lunas"); entries are kept as history.
  const isOwner = user.role === "owner";
  const canReverse = isOwner && o.status !== "dibatalkan" && o.paidRp > 0;

  const entryCol = columnHelper<ApiOrderPayment>();
  const entryColumns = entryCol.columns([
    entryCol.accessor("paidDate", { header: "Tanggal", cell: (c) => formatDate(c.getValue()) }),
    entryCol.accessor("amountRp", {
      header: "Jumlah",
      cell: (c) => (c.row.original.reversedAt ? <span className="text-text-tertiary line-through">{formatRupiah(c.getValue())}</span> : formatRupiah(c.getValue())),
      meta: { align: "end" },
    }),
    entryCol.display({
      id: "actions",
      header: "",
      cell: (c) =>
        c.row.original.reversedAt ? (
          <span className="text-caption-1-regular text-text-tertiary">Dibatalkan{c.row.original.reverseReason ? ` · ${c.row.original.reverseReason}` : ""}</span>
        ) : canReverse ? (
          <Button variant="ghost" size="small" onClick={() => setReversing(c.row.original.paymentId)}>Batalkan</Button>
        ) : null,
      meta: { align: "end" },
    }),
  ]);
  const reversingEntry = o.payments.find((e) => e.paymentId === reversing);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={o.customerName}
        subtitle={o.scheduledDeliveryDate ? `Kirim ${formatDate(o.scheduledDeliveryDate, { weekday: "long", day: "numeric", month: "long" })}` : "Tanpa tanggal kirim"}
        back="/pesanan"
      />

      <Card className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <ApiOrderStatusChip status={o.status} />
          {/* The bill is voided when an order is cancelled, so its payment status means nothing then. */}
          {o.status !== "dibatalkan" ? <ApiPaymentChip status={o.paymentStatus} remainingRp={left} /> : null}
        </div>
        <div className="flex items-end justify-between">
          <div className="flex flex-col">
            <span className="text-body-2-regular text-text-secondary">Total</span>
            <span className="text-title-1-semibold text-text-primary tabular-nums">{formatRupiah(o.totalRp)}</span>
          </div>
          <span className="text-body-medium text-text-secondary">{formatDus(o.totalDus)}</span>
        </div>
        {o.status === "dipesan" ? (
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <ModalTrigger>
              <Button variant="ghost" leadingIcon={RiCloseLine} className="h-11">Batalkan</Button>
              <AlertDialog
                title="Batalkan pesanan?"
                description="Pesanan tidak akan muncul di daftar kirim. Stok tidak berubah."
                confirmLabel="Batalkan pesanan"
                cancelLabel="Kembali"
                onConfirm={async () => {
                  try {
                    await cancelOrder(id);
                    toast.info("Pesanan dibatalkan");
                    refresh();
                  } catch (err) {
                    toast.error(err instanceof ApiError ? err.message : "Gagal membatalkan pesanan");
                  }
                }}
              />
            </ModalTrigger>
            <Button variant="secondary" leadingIcon={RiEditLine} onClick={() => setEditing(true)} className="h-11">Ubah</Button>
            <Button leadingIcon={RiCheckLine} onClick={() => setDelivering(true)} className="col-span-2 h-11 sm:col-span-1">Tandai terkirim</Button>
          </div>
        ) : null}
        {canReverse ? (
          <Button variant="ghost" size="small" leadingIcon={RiArrowGoBackLine} className="self-end" onClick={() => setReversing("all")}>
            {o.paymentStatus === "lunas" ? "Batalkan lunas" : "Batalkan pembayaran"}
          </Button>
        ) : null}
        {canPay ? (
          <Button leadingIcon={RiWallet3Line} onClick={() => setPaying(true)} className="h-11">Catat pembayaran bon</Button>
        ) : null}
        {o.status === "dikirim" ? (
          <ModalTrigger>
            <Button variant="ghost" size="small" leadingIcon={RiArrowGoBackLine} className="self-end">Kembali ke belum dikirim</Button>
            <AlertDialog
              title="Kembalikan ke belum dikirim?"
              description={`Stok ${formatDus(o.totalDus)} kembali ke gudang. Pesanan bisa diubah atau dikirim ulang.`}
              confirmLabel="Kembalikan"
              cancelLabel="Batal"
              onConfirm={async () => {
                try {
                  await revertDelivery(id);
                  toast.info("Pesanan kembali ke belum dikirim");
                  refresh();
                } catch (err) {
                  toast.error(err instanceof ApiError ? err.message : "Gagal mengembalikan pesanan");
                }
              }}
            />
          </ModalTrigger>
        ) : null}
        {o.status === "dibatalkan" ? (
          <ModalTrigger>
            <Button variant="ghost" size="small" leadingIcon={RiArrowGoBackLine} className="self-end">Buka kembali pesanan</Button>
            <AlertDialog
              variant="default"
              title="Buka kembali pesanan?"
              description="Pesanan kembali berstatus belum dikirim dan bisa diubah atau dikirim."
              confirmLabel="Buka kembali"
              cancelLabel="Batal"
              onConfirm={async () => {
                try {
                  await reopenOrder(id);
                  toast.info("Pesanan dibuka kembali");
                  refresh();
                } catch (err) {
                  toast.error(err instanceof ApiError ? err.message : "Gagal membuka pesanan");
                }
              }}
            />
          </ModalTrigger>
        ) : null}
      </Card>

      <div className="flex flex-col">
        <SectionTitle>Barang</SectionTitle>
        <DataTable
          label="Barang dalam pesanan"
          rows={o.items}
          columns={itemColumns}
          rowKey={(r) => r.productId}
          rowHref={(r) => `/stok/${r.productId}`}
          size="sm"
          mobile={(r) => ({
            title: r.productName,
            subtitle: `${formatDus(r.qtyDus)} × ${formatRupiah(r.pricePerDusRp)}`,
            trailing: <span className="text-body-semibold text-text-primary tabular-nums">{formatRupiah(r.subtotalRp)}</span>,
          })}
        />
      </div>

      <div className="flex flex-col">
        <SectionTitle>Pembayaran</SectionTitle>
        <p className="px-1 pb-2 text-body-2-regular text-text-secondary">
          {isBon ? "Dicatat sebagai bon" : "Dibayar tunai"} · dibayar {formatRupiah(o.paidRp)} dari {formatRupiah(o.totalRp)}
        </p>
        <DataTable
          label="Riwayat pembayaran"
          rows={o.payments}
          columns={entryColumns}
          rowKey={(e) => e.paymentId}
          size="sm"
          defaultSort={[{ id: "paidDate", desc: true }]}
          empty={<p className="px-1 text-body-2-regular text-text-tertiary">Belum ada pembayaran.</p>}
          mobile={(e) => ({
            title: e.reversedAt ? <span className="line-through text-text-tertiary">{formatRupiah(e.amountRp)}</span> : formatRupiah(e.amountRp),
            subtitle: e.reversedAt ? `${formatDate(e.paidDate)} · dibatalkan${e.reverseReason ? ` (${e.reverseReason})` : ""}` : formatDate(e.paidDate),
            trailing: e.reversedAt ? null : canReverse ? <Button variant="ghost" size="small" onClick={() => setReversing(e.paymentId)}>Batalkan</Button> : <span className="text-caption-1-regular text-text-tertiary">diterima</span>,
          })}
        />
      </div>

      <ListRow href={`/toko/${o.storeId}`} title="Lihat pelanggan" className="rounded-3xl border border-border-button-default bg-background-primary-default" />

      <DeliverDialog orderId={id} customerName={o.customerName} totalDus={o.totalDus} totalRp={o.totalRp} paymentMethod={o.paymentMethod} isOpen={delivering} onOpenChange={setDelivering} onDelivered={refresh} />
      {o.status === "dipesan" ? (
        <EditOrderDrawer order={o} isOpen={editing} onOpenChange={setEditing} onSaved={refresh} />
      ) : null}
      {canReverse ? (
        <ReversePaymentDialog
          orderId={id}
          paymentId={reversing && reversing !== "all" ? reversing : undefined}
          summary={reversingEntry ? `${formatRupiah(reversingEntry.amountRp)} · ${formatDate(reversingEntry.paidDate)}` : `${o.customerName} · dibayar ${formatRupiah(o.paidRp)}`}
          isOpen={reversing !== null}
          onOpenChange={(open) => { if (!open) setReversing(null); }}
          onReversed={refresh}
        />
      ) : null}
      {canPay ? (
        <PayDrawer
          isOpen={paying}
          onOpenChange={setPaying}
          title="Pembayaran bon"
          description={o.customerName}
          remaining={left}
          onPay={(amount) => (left === amount ? settleOrder(id) : payOrder(id, amount))}
          onPaid={refresh}
        />
      ) : null}
    </div>
  );
}
