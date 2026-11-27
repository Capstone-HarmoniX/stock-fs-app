"use client";

import { useState } from "react";
import { RiArrowGoBackLine, RiCheckLine, RiCloseLine, RiEditLine, RiFileList3Line, RiWallet3Line } from "@remixicon/react";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { EditOrderDrawer } from "@/components/app/edit-order-drawer";
import { Card, EmptyState, ListRow, PageHeader, SectionTitle } from "@/components/app/ui";
import { Button } from "@/components/base/buttons/button";
import { AlertDialog, ModalTrigger } from "@/components/base/modal/modal";
import { toast } from "@/components/base/toast/toast";
import { DeliverDialog, PayDrawer } from "@/components/screens/payment-dialogs";
import { OrderStatusChip, PaymentChip } from "@/components/screens/status";
import { orderDus, orderTotal, paidAmount, remaining } from "@/lib/domain";
import { formatDate, formatDateTime, formatDus, formatRupiah } from "@/lib/format";
import { useLookups, useStore } from "@/lib/store";
import type { OrderItem, PaymentEntry } from "@/lib/types";

interface ItemRow extends OrderItem {
  name: string;
}

const itemCol = columnHelper<ItemRow>();
const itemColumns = itemCol.columns([
  itemCol.accessor("name", { header: "Produk" }),
  itemCol.accessor("qtyDus", { header: "Dus", meta: { align: "end" } }),
  itemCol.accessor("pricePerDus", { header: "Harga/dus", cell: (c) => formatRupiah(c.getValue()), meta: { align: "end" } }),
  itemCol.accessor((r) => r.qtyDus * r.pricePerDus, { id: "subtotal", header: "Subtotal", cell: (c) => <span className="text-body-semibold">{formatRupiah(c.getValue())}</span>, meta: { align: "end" } }),
]);

const entryCol = columnHelper<PaymentEntry>();
const entryColumns = entryCol.columns([
  entryCol.accessor("paidAt", { header: "Tanggal", cell: (c) => formatDateTime(c.getValue()) }),
  entryCol.accessor("amount", { header: "Jumlah", cell: (c) => formatRupiah(c.getValue()), meta: { align: "end" } }),
]);

export function OrderScreen({ id }: { id: string }) {
  const { state, cancelOrder, recordPayment, revertDelivery, reopenOrder } = useStore();
  const { product, store, paymentFor } = useLookups();
  const [delivering, setDelivering] = useState(false);
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const order = state.orders.find((o) => o.id === id);

  if (!order) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Pesanan" back="/pesanan" />
        <EmptyState icon={RiFileList3Line} title="Pesanan tidak ditemukan" />
      </div>
    );
  }

  const s = store(order.storeId);
  const payment = paymentFor(order.id);
  const itemRows: ItemRow[] = order.items.map((i) => ({ ...i, name: product(i.productId)?.name ?? "Produk" }));
  const left = payment ? remaining(payment) : 0;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={s?.name ?? "Pesanan"} subtitle={`Kirim ${formatDate(order.deliveryDate, { weekday: "long", day: "numeric", month: "long" })}`} back="/pesanan" />

      <Card className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <OrderStatusChip status={order.status} />
          <PaymentChip payment={payment} />
        </div>
        <div className="flex items-end justify-between">
          <div className="flex flex-col">
            <span className="text-body-2-regular text-text-secondary">Total</span>
            <span className="text-title-1-semibold text-text-primary tabular-nums">{formatRupiah(orderTotal(order))}</span>
          </div>
          <span className="text-body-medium text-text-secondary">{formatDus(orderDus(order))}</span>
        </div>
        {order.status === "confirmed" ? (
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <ModalTrigger>
              <Button variant="ghost" leadingIcon={RiCloseLine} className="h-11">Batalkan</Button>
              <AlertDialog
                title="Batalkan pesanan?"
                description="Pesanan tidak akan muncul di daftar kirim. Stok tidak berubah."
                confirmLabel="Batalkan pesanan"
                cancelLabel="Kembali"
                onConfirm={() => {
                  const r = cancelOrder(order.id);
                  if (r.ok) toast.info("Pesanan dibatalkan");
                  else toast.error(r.error);
                }}
              />
            </ModalTrigger>
            <Button variant="secondary" leadingIcon={RiEditLine} onClick={() => setEditing(true)} className="h-11">Ubah</Button>
            <Button leadingIcon={RiCheckLine} onClick={() => setDelivering(true)} className="col-span-2 h-11 sm:col-span-1">Tandai terkirim</Button>
          </div>
        ) : null}
        {payment && left > 0 ? (
          <Button leadingIcon={RiWallet3Line} onClick={() => setPaying(true)} className="h-11">Catat pembayaran bon</Button>
        ) : null}
        {order.status === "delivered" ? (
          <ModalTrigger>
            <Button variant="ghost" size="small" leadingIcon={RiArrowGoBackLine} className="self-end">Kembali ke belum dikirim</Button>
            <AlertDialog
              title="Kembalikan ke belum dikirim?"
              description={`Stok ${formatDus(orderDus(order))} kembali ke gudang dan catatan pembayarannya dihapus. Pesanan bisa diubah atau dikirim ulang.`}
              confirmLabel="Kembalikan"
              cancelLabel="Batal"
              onConfirm={() => {
                const r = revertDelivery(order.id);
                if (r.ok) toast.info("Pesanan kembali ke belum dikirim");
                else toast.error(r.error);
              }}
            />
          </ModalTrigger>
        ) : null}
        {order.status === "cancelled" ? (
          <ModalTrigger>
            <Button variant="ghost" size="small" leadingIcon={RiArrowGoBackLine} className="self-end">Buka kembali pesanan</Button>
            <AlertDialog
              variant="default"
              title="Buka kembali pesanan?"
              description="Pesanan kembali berstatus belum dikirim dan bisa diubah atau dikirim."
              confirmLabel="Buka kembali"
              cancelLabel="Batal"
              onConfirm={() => {
                const r = reopenOrder(order.id);
                if (r.ok) toast.info("Pesanan dibuka kembali");
                else toast.error(r.error);
              }}
            />
          </ModalTrigger>
        ) : null}
      </Card>

      <div className="flex flex-col">
        <SectionTitle>Barang</SectionTitle>
        <DataTable
          label="Barang dalam pesanan"
          rows={itemRows}
          columns={itemColumns}
          rowKey={(r) => r.productId}
          rowHref={(r) => `/stok/${r.productId}`}
          size="sm"
          mobile={(r) => ({
            title: r.name,
            subtitle: `${formatDus(r.qtyDus)} × ${formatRupiah(r.pricePerDus)}`,
            trailing: <span className="text-body-semibold text-text-primary tabular-nums">{formatRupiah(r.qtyDus * r.pricePerDus)}</span>,
          })}
        />
      </div>

      {payment ? (
        <div className="flex flex-col">
          <SectionTitle>Pembayaran</SectionTitle>
          <p className="px-1 pb-2 text-body-2-regular text-text-secondary">
            {payment.method === "bon" ? "Dicatat sebagai bon" : "Dibayar tunai"} · dibayar {formatRupiah(paidAmount(payment))} dari {formatRupiah(payment.amount)}
          </p>
          <DataTable
            label="Riwayat pembayaran"
            rows={payment.entries}
            columns={entryColumns}
            rowKey={(e) => e.id}
            size="sm"
            defaultSort={[{ id: "paidAt", desc: true }]}
            empty={<p className="px-1 text-body-2-regular text-text-tertiary">Belum ada pembayaran.</p>}
            mobile={(e) => ({ title: formatRupiah(e.amount), subtitle: formatDateTime(e.paidAt), trailing: <span className="text-caption-1-regular text-text-tertiary">diterima</span> })}
          />
        </div>
      ) : null}

      <ListRow href={`/toko/${order.storeId}`} title="Lihat pelanggan" subtitle={s?.area} className="rounded-3xl border border-border-button-default bg-background-primary-default" />

      <DeliverDialog order={order} isOpen={delivering} onOpenChange={setDelivering} />
      {order.status === "confirmed" ? (
        <EditOrderDrawer order={order} isOpen={editing} onOpenChange={setEditing} />
      ) : null}
      {payment ? (
        <PayDrawer
          isOpen={paying}
          onOpenChange={setPaying}
          title="Pembayaran bon"
          description={s?.name}
          remaining={left}
          onPay={(amount) => recordPayment(payment.id, amount)}
        />
      ) : null}
    </div>
  );
}
