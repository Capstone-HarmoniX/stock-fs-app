"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RiAddLine, RiArchiveLine, RiArrowDownLine, RiArrowUpLine, RiBox3Line, RiDeleteBinLine, RiEditLine, RiInboxUnarchiveLine, RiLogoutBoxRLine, RiScales3Line } from "@remixicon/react";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { AlertDialog, ModalTrigger } from "@/components/base/modal/modal";
import { Spinner } from "@/components/base/spinner/spinner";
import { toast } from "@/components/base/toast/toast";
import { columnHelper, DataTable } from "@/components/app/data-table";
import { Card, EmptyState, PageHeader, SectionTitle } from "@/components/app/ui";
import { AdjustDrawer, ProductDrawer, StockInDrawer, StockOutDrawer } from "@/components/screens/stock-drawers";
import { ApiError } from "@/lib/api/client";
import { deleteProduct, getProduct, listMovements, setProductArchived, type ApiMovement } from "@/lib/api/products";
import { useApi } from "@/lib/api/use-api";
import { formatDateTime, formatDus, formatNumber, formatRupiah } from "@/lib/format";

const SOURCE_LABEL: Record<ApiMovement["source"], string> = {
  initial: "Stok awal",
  in: "Barang masuk",
  out: "Barang keluar",
  delivery: "Dikirim",
  adjust: "Hitung ulang",
};

function movementLabel(m: ApiMovement): string {
  if (m.source === "delivery") {
    return m.type === "in" ? `Pengiriman dibatalkan${m.customerName ? ` (${m.customerName})` : ""}` : `Dikirim ke ${m.customerName ?? "toko"}`;
  }
  return SOURCE_LABEL[m.source];
}

function QtyDelta({ m }: { m: ApiMovement }) {
  const signed = m.type === "in" ? m.qtyDus : -m.qtyDus;
  return <span className={signed > 0 ? "text-body-semibold text-status-lime-text tabular-nums" : "text-body-semibold text-text-primary tabular-nums"}>{signed > 0 ? "+" : ""}{signed}</span>;
}

interface MovementRow {
  movement: ApiMovement;
  label: string;
}

const col = columnHelper<MovementRow>();
const movementColumns = col.columns([
  col.accessor((r) => r.movement.createdAt, { id: "date", header: "Waktu", cell: (c) => formatDateTime(c.getValue()) }),
  col.accessor("label", { header: "Keterangan" }),
  col.accessor((r) => r.movement.note ?? "", { id: "note", header: "Catatan", cell: (c) => <span className="text-text-secondary">{c.getValue() || "–"}</span> }),
  col.accessor((r) => r.movement.movementId, { id: "qty", header: "Dus", cell: (c) => <QtyDelta m={c.row.original.movement} />, meta: { align: "end" } }),
]);

export function ProductScreen({ id }: { id: string }) {
  const router = useRouter();
  const [sheet, setSheet] = useState<"in" | "out" | "adjust" | "edit" | null>(null);

  const product = useApi((signal) => getProduct(id, signal), [id]);
  const movements = useApi((signal) => listMovements(id, signal), [id]);

  if (product.loading && !product.data) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Produk" back="/stok" />
        <div className="flex justify-center py-16"><Spinner /></div>
      </div>
    );
  }

  const p = product.data;
  if (!p) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Produk" back="/stok" />
        <EmptyState icon={RiBox3Line} title="Produk tidak ditemukan" />
      </div>
    );
  }

  const refreshAll = () => { product.refresh(); movements.refresh(); };
  const history: MovementRow[] = (movements.data?.items ?? []).map((m) => ({ movement: m, label: movementLabel(m) }));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={p.name}
        subtitle={p.category}
        back="/stok"
        actions={<Button size="small" variant="secondary" leadingIcon={RiEditLine} onClick={() => setSheet("edit")}>Ubah</Button>}
      />

      <Card className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-body-2-regular text-text-secondary">Stok di gudang</span>
            <span className="text-large-title-semibold text-text-primary tabular-nums">
              {formatNumber(p.stockDus)} <span className="text-headline-regular text-text-secondary">dus</span>
            </span>
          </div>
          <div className="flex items-center gap-2">
            {p.stockStatus === "habis" ? <Chip color="rose">Habis</Chip> : p.stockStatus === "menipis" ? <Chip color="orange">Menipis</Chip> : <Chip color="lime">Aman</Chip>}
            {p.archived ? <Chip color="neutral">Diarsipkan</Chip> : null}
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center">
          {[
            ["Dipesan", formatDus(p.reservedDus)],
            ["Sisa bebas", formatDus(p.availableDus)],
            ["Minimum", formatDus(p.minStockDus)],
          ].map(([k, v]) => (
            <div key={k} className="flex flex-col gap-0.5 rounded-2xl bg-background-secondary-default px-2 py-2.5">
              <dt className="text-caption-1-regular text-text-secondary">{k}</dt>
              <dd className="text-body-semibold text-text-primary tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-body-2-regular text-text-secondary">Harga {formatRupiah(p.pricePerDusRp)} per dus</p>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button leadingIcon={RiAddLine} onClick={() => setSheet("in")} className="h-11">Barang masuk</Button>
          <Button variant="secondary" leadingIcon={RiLogoutBoxRLine} onClick={() => setSheet("out")} className="h-11">Barang keluar</Button>
          <Button variant="secondary" leadingIcon={RiScales3Line} onClick={() => setSheet("adjust")} className="h-11">Hitung ulang</Button>
        </div>
      </Card>

      <div className="flex justify-end gap-2">
        <ModalTrigger>
          <Button variant="ghost" size="small" leadingIcon={p.archived ? RiInboxUnarchiveLine : RiArchiveLine}>
            {p.archived ? "Aktifkan kembali" : "Arsipkan"}
          </Button>
          <AlertDialog
            variant={p.archived ? "default" : "danger"}
            title={p.archived ? "Aktifkan kembali produk?" : "Arsipkan produk?"}
            description={p.archived
              ? `${p.name} akan tampil lagi di daftar stok dan bisa dipilih saat membuat pesanan.`
              : `${p.name} disembunyikan dari daftar stok aktif dan tidak bisa dipilih untuk pesanan baru. Stok dan riwayatnya tetap tersimpan.`}
            confirmLabel={p.archived ? "Aktifkan" : "Arsipkan"}
            cancelLabel="Batal"
            onConfirm={async () => {
              try {
                await setProductArchived(id, !p.archived);
                toast.success(p.archived ? "Produk diaktifkan kembali" : "Produk diarsipkan", { description: p.name });
                refreshAll();
              } catch (err) {
                toast.error(err instanceof ApiError ? err.message : "Gagal memperbarui produk");
              }
            }}
          />
        </ModalTrigger>
        <ModalTrigger>
          <Button variant="ghost" size="small" leadingIcon={RiDeleteBinLine} className="text-text-error-primary">Hapus</Button>
          <AlertDialog
            title="Hapus produk?"
            description={`${p.name} dan seluruh riwayat stoknya akan dihapus permanen dan tidak bisa dikembalikan. Produk yang pernah masuk pesanan tidak bisa dihapus, arsipkan saja.`}
            confirmLabel="Hapus"
            cancelLabel="Batal"
            onConfirm={async () => {
              try {
                await deleteProduct(id);
                toast.success("Produk dihapus", { description: p.name });
                router.push("/stok");
              } catch (err) {
                toast.error("Produk tidak bisa dihapus", { description: err instanceof ApiError ? err.message : undefined });
              }
            }}
          />
        </ModalTrigger>
      </div>

      <div className="flex flex-col">
        <SectionTitle>Riwayat stok</SectionTitle>
        <DataTable
          label="Riwayat stok"
          rows={history}
          columns={movementColumns}
          rowKey={(r) => r.movement.movementId}
          rowHref={(r) => (r.movement.referenceId ? `/pesanan/${r.movement.referenceId}` : undefined)}
          defaultSort={[{ id: "date", desc: true }]}
          size="sm"
          empty={<EmptyState icon={RiBox3Line} title="Belum ada pergerakan stok" />}
          mobile={(r) => {
            const up = r.movement.type === "in";
            const Icon = up ? RiArrowUpLine : RiArrowDownLine;
            return {
              leading: (
                <span className={up ? "flex size-9 items-center justify-center rounded-full bg-status-lime-background" : "flex size-9 items-center justify-center rounded-full bg-status-rose-background"}>
                  <Icon className={up ? "size-4 text-status-lime-text" : "size-4 text-status-rose-text"} aria-hidden />
                </span>
              ),
              title: r.label,
              subtitle: [formatDateTime(r.movement.createdAt), r.movement.note].filter(Boolean).join(" · "),
              trailing: <QtyDelta m={r.movement} />,
            };
          }}
        />
      </div>

      <StockInDrawer isOpen={sheet === "in"} onOpenChange={(o) => setSheet(o ? "in" : null)} productId={id} productName={p.name} currentStock={p.stockDus} onSaved={refreshAll} />
      <StockOutDrawer isOpen={sheet === "out"} onOpenChange={(o) => setSheet(o ? "out" : null)} productId={id} productName={p.name} currentStock={p.stockDus} onSaved={refreshAll} />
      <AdjustDrawer isOpen={sheet === "adjust"} onOpenChange={(o) => setSheet(o ? "adjust" : null)} productId={id} productName={p.name} currentStock={p.stockDus} onSaved={refreshAll} />
      <ProductDrawer isOpen={sheet === "edit"} onOpenChange={(o) => setSheet(o ? "edit" : null)} product={p} onSaved={refreshAll} />
    </div>
  );
}
