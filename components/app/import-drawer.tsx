"use client";

import { useMemo, useState } from "react";
import {
  RiAlertLine,
  RiCheckboxCircleLine,
  RiCloseCircleLine,
  RiDownload2Line,
  RiErrorWarningLine,
  RiFileExcel2Line,
  RiFileTextLine,
  RiUpload2Line,
} from "@remixicon/react";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import { FileUpload } from "@/components/base/file-upload/file-upload";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Spinner } from "@/components/base/spinner/spinner";
import { toast } from "@/components/base/toast/toast";
import { ScrollFade, useScrollFade } from "@/components/foundations/scroll-fade/scroll-fade";
import { ApiError } from "@/lib/api/client";
import {
  commitImport,
  downloadImportTemplate,
  previewImportFile,
  type ImportEntity,
  type ImportPreviewData,
  type PreviewRowStatus,
} from "@/lib/api/import";
import { formatDate, formatNumber } from "@/lib/format";
import { useIsDesktop } from "@/lib/use-media";
import { cx } from "@/utils/cx";

const ENTITY_COPY: Record<
  ImportEntity,
  {
    title: string;
    description: string;
    requiredCols: string;
    optionalCols: string;
    note: string;
  }
> = {
  products: {
    title: "Unggah Data Stok",
    description: "Impor produk dan stok awal dari file CSV atau Excel (.xlsx).",
    requiredCols: "nama_produk, kategori, harga_per_dus (> 0)",
    optionalCols: "stok_awal (>= 0), stok_minimum (>= 0)",
    note: "Baris dengan kolom wajib kosong atau angka minus otomatis di-drop. Produk yang sudah ada akan ditambah stoknya.",
  },
  orders: {
    title: "Unggah Data Pesanan",
    description: "Impor pesanan dari file CSV atau Excel (.xlsx).",
    requiredCols: "nama_pelanggan, nama_produk, jumlah_dus (> 0), metode_bayar (cash/bon)",
    optionalCols: "kode_pesanan, tanggal_pesan, tanggal_kirim",
    note: "Gunakan kode_pesanan yang sama untuk menggabungkan beberapa produk ke 1 pesanan. Metode bon hanya untuk agen.",
  },
  stores: {
    title: "Unggah Data Pelanggan",
    description: "Impor daftar pelanggan (toko/agen) dari file CSV atau Excel (.xlsx).",
    requiredCols: "nama_pelanggan",
    optionalCols: "jenis (toko/agen), area, telepon (8–15 digit), catatan",
    note: "Pelanggan yang sudah terdaftar atau nama kosong otomatis di-drop. Kolom opsional boleh dikosongkan.",
  },
};

function RowStatusChip({ status }: { status: PreviewRowStatus }) {
  if (status === "valid") return <Chip color="lime" variant="caption">Valid</Chip>;
  if (status === "warning") return <Chip color="orange" variant="caption">Peringatan</Chip>;
  return <Chip color="rose" variant="caption">Di-drop</Chip>;
}

export function ImportDrawer({
  entity,
  isOpen,
  onOpenChange,
  onImported,
}: {
  entity: ImportEntity;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}) {
  const desktop = useIsDesktop();
  const copy = ENTITY_COPY[entity];
  const fade = useScrollFade();

  const [preview, setPreview] = useState<ImportPreviewData | null>(null);
  const [filter, setFilter] = useState<"all" | PreviewRowStatus>("all");
  const [analyzing, setAnalyzing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [downloading, setDownloading] = useState<"xlsx" | "csv" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const busy = analyzing || committing;

  const reset = () => {
    setPreview(null);
    setFilter("all");
    setError(null);
    fade.reset();
  };

  const handleOpenChange = (open: boolean) => {
    if (busy) return;
    if (!open) reset();
    onOpenChange(open);
  };

  const handleDownload = async (format: "xlsx" | "csv") => {
    setDownloading(format);
    setError(null);
    try {
      await downloadImportTemplate(entity, format);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Gagal mengunduh template.");
    } finally {
      setDownloading(null);
    }
  };

  const handleFile = async (file: File) => {
    setAnalyzing(true);
    setError(null);
    try {
      const data = await previewImportFile(entity, file);
      setPreview(data);
      setFilter(data.droppedCount > 0 ? "dropped" : data.warningCount > 0 ? "warning" : "all");
      fade.reset();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Gagal memproses file unggahan.");
    } finally {
      setAnalyzing(false);
    }
  };

  const cleanTotal = preview ? preview.validCount + preview.warningCount : 0;

  const handleCommit = async (close: () => void) => {
    if (!preview || cleanTotal === 0 || committing) return;
    setCommitting(true);
    setError(null);
    try {
      const res = await commitImport(entity, preview.importId);
      toast.success(res.message);
      onImported();
      reset();
      close();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Gagal menyimpan data impor.");
    } finally {
      setCommitting(false);
    }
  };

  const handleCheckFirst = (close: () => void) => {
    toast.info("Impor dibatalkan. Silakan periksa dan perbaiki data pada file Anda terlebih dahulu.");
    reset();
    close();
  };

  const filteredRows = useMemo(() => {
    if (!preview) return [];
    if (filter === "all") return preview.rows;
    return preview.rows.filter((r) => r.status === filter);
  }, [preview, filter]);

  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={handleOpenChange}
      placement={desktop ? "end" : "bottom"}
      size="lg"
      className="max-h-[92dvh]"
    >
      {({ close }) => (
        <>
          <DrawerHeader title={copy.title} description={copy.description} closeLabel="Tutup" />
          <DrawerBody className="flex min-h-0 flex-col gap-4">
            {!preview ? (
              <>
                <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-col gap-0.5">
                      <p className="text-body-medium text-text-primary">Template Impor</p>
                      <p className="text-caption-1-regular text-text-secondary">
                        Unduh template agar nama kolom sesuai format sistem.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="small"
                        variant="secondary"
                        leadingIcon={RiFileExcel2Line}
                        disabled={downloading !== null || analyzing}
                        onClick={() => handleDownload("xlsx")}
                      >
                        {downloading === "xlsx" ? "Mengunduh…" : "Template .xlsx"}
                      </Button>
                      <Button
                        size="small"
                        variant="secondary"
                        leadingIcon={RiDownload2Line}
                        disabled={downloading !== null || analyzing}
                        onClick={() => handleDownload("csv")}
                      >
                        {downloading === "csv" ? "Mengunduh…" : ".csv"}
                      </Button>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 border-t border-separator-border pt-3 text-caption-1-regular text-text-secondary">
                    <p>
                      <span className="text-caption-1-medium text-text-primary">Kolom wajib:</span> {copy.requiredCols}
                    </p>
                    <p>
                      <span className="text-caption-1-medium text-text-primary">Kolom opsional:</span> {copy.optionalCols}
                    </p>
                    <p className="text-text-tertiary">{copy.note}</p>
                  </div>
                </div>

                {analyzing ? (
                  <div className="flex h-[164px] flex-col items-center justify-center gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default">
                    <Spinner size="md" />
                    <p className="text-body-2-medium text-text-secondary">Memeriksa dan memvalidasi data…</p>
                  </div>
                ) : (
                  <FileUpload
                    allowedExtensions={["csv", "xlsx"]}
                    maxBytes={5 * 1024 * 1024}
                    onUploadComplete={handleFile}
                  />
                )}
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-border-button-default bg-background-secondary-default px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {preview.fileName.toLowerCase().endsWith(".xlsx") ? (
                      <RiFileExcel2Line className="size-5 shrink-0 text-foreground-icon-secondary" aria-hidden />
                    ) : (
                      <RiFileTextLine className="size-5 shrink-0 text-foreground-icon-secondary" aria-hidden />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-body-2-medium text-text-primary">{preview.fileName}</p>
                      <p className="text-caption-1-regular text-text-tertiary">
                        {formatNumber(preview.totalRows)} baris diperiksa
                      </p>
                    </div>
                  </div>
                  <Button size="small" variant="secondary" leadingIcon={RiUpload2Line} disabled={committing} onClick={reset}>
                    Ganti file
                  </Button>
                </div>

                {preview.previouslyImportedAt ? (
                  <p role="status" className="flex items-start gap-2.5 rounded-2xl bg-status-orange-background p-3.5 text-body-2-medium text-status-orange-text">
                    <RiAlertLine className="mt-0.5 size-5 shrink-0" aria-hidden />
                    File yang sama sudah pernah disimpan pada {formatDate(preview.previouslyImportedAt.slice(0, 10))}. Menyimpan lagi akan mengimpor isinya sekali lagi.
                  </p>
                ) : null}

                {preview.hasIssues ? (
                  <div
                    role="status"
                    className={cx(
                      "flex items-start gap-2.5 rounded-2xl p-3.5",
                      preview.droppedCount > 0 ? "bg-status-rose-background text-status-rose-text" : "bg-status-orange-background text-status-orange-text",
                    )}
                  >
                    <RiAlertLine className="mt-0.5 size-5 shrink-0" aria-hidden />
                    <div className="flex flex-col gap-1 text-body-2-regular">
                      <p className="text-body-2-medium">
                        {preview.droppedCount > 0
                          ? `Ditemukan ${formatNumber(preview.droppedCount)} baris bermasalah (null / minus / tidak valid)`
                          : `Ditemukan ${formatNumber(preview.warningCount)} peringatan sebelum simpan`}
                      </p>
                      <p className="text-caption-1-regular">
                        {cleanTotal > 0
                          ? "Jika lanjut, baris bermasalah otomatis di-drop dan hanya data bersih yang disimpan. Jika ragu, klik \"Cek Data Dulu\" untuk memperbaiki file Anda."
                          : "Tidak ada baris valid yang dapat disimpan. Silakan periksa dan perbaiki file Anda terlebih dahulu."}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-2xl bg-status-lime-background p-3.5 text-status-lime-text"
                  >
                    <RiCheckboxCircleLine className="mt-0.5 size-5 shrink-0" aria-hidden />
                    <div className="flex flex-col gap-0.5">
                      <p className="text-body-2-medium">Semua data valid ({formatNumber(preview.validCount)} baris)</p>
                      <p className="text-caption-1-regular">Tidak ditemukan kolom wajib kosong, angka minus, atau konflik data.</p>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <div className="flex flex-col gap-0.5 rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2">
                    <span className="text-caption-1-regular text-text-tertiary">Valid</span>
                    <span className="text-headline-semibold text-status-lime-text tabular-nums">{formatNumber(preview.validCount)}</span>
                  </div>
                  <div className="flex flex-col gap-0.5 rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2">
                    <span className="text-caption-1-regular text-text-tertiary">Peringatan</span>
                    <span className="text-headline-semibold text-status-orange-text tabular-nums">{formatNumber(preview.warningCount)}</span>
                  </div>
                  <div className="flex flex-col gap-0.5 rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2">
                    <span className="text-caption-1-regular text-text-tertiary">Di-drop</span>
                    <span className="text-headline-semibold text-status-rose-text tabular-nums">{formatNumber(preview.droppedCount)}</span>
                  </div>
                </div>

                <SegmentedControl
                  aria-label="Filter hasil pratinjau"
                  selectedKeys={new Set([filter])}
                  onSelectionChange={(k) => {
                    const v = [...k][0];
                    if (v) {
                      setFilter(v as "all" | PreviewRowStatus);
                      fade.reset();
                    }
                  }}
                >
                  <SegmentedControlItem id="all">Semua ({preview.totalRows})</SegmentedControlItem>
                  <SegmentedControlItem id="dropped">Di-drop ({preview.droppedCount})</SegmentedControlItem>
                  <SegmentedControlItem id="warning">Peringatan ({preview.warningCount})</SegmentedControlItem>
                  <SegmentedControlItem id="valid">Valid ({preview.validCount})</SegmentedControlItem>
                </SegmentedControl>

                <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-border-button-default bg-background-primary-default">
                  <div onScroll={fade.onScroll} className="max-h-[300px] overflow-y-auto divide-y divide-separator-border">
                    {filteredRows.length === 0 ? (
                      <p className="p-6 text-center text-body-2-regular text-text-tertiary">
                        Tidak ada baris pada kategori ini.
                      </p>
                    ) : (
                      filteredRows.map((row) => (
                        <div key={`${row.rowNumber}-${row.status}`} className="flex flex-col gap-1.5 px-3.5 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="shrink-0 text-caption-1-medium text-text-tertiary tabular-nums">
                                Baris {row.rowNumber}
                              </span>
                              <span className="truncate text-body-2-medium text-text-primary">{row.summary}</span>
                            </div>
                            <RowStatusChip status={row.status} />
                          </div>
                          {row.reasons.length > 0 ? (
                            <ul className="flex flex-col gap-0.5 ps-4 text-caption-1-regular text-text-secondary">
                              {row.reasons.map((reason, idx) => (
                                <li key={idx} className="flex items-start gap-1.5">
                                  {row.status === "dropped" ? (
                                    <RiCloseCircleLine className="mt-0.5 size-3.5 shrink-0 text-status-rose-text" aria-hidden />
                                  ) : (
                                    <RiAlertLine className="mt-0.5 size-3.5 shrink-0 text-status-orange-text" aria-hidden />
                                  )}
                                  <span>{reason}</span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                  <ScrollFade progress={fade.progress} surfaceClassName="from-background-primary-default" />
                </div>
              </>
            )}

            {error ? (
              <p role="alert" className="flex items-start gap-2 rounded-xl bg-background-tertiary-error px-3 py-2 text-body-2-medium text-text-error-primary">
                <RiErrorWarningLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                {error}
              </p>
            ) : null}
          </DrawerBody>

          <DrawerFooter>
            {!preview ? (
              <Button variant="secondary" onClick={close} disabled={busy} className="h-11 flex-1 sm:flex-none">
                Tutup
              </Button>
            ) : (
              <>
                <Button
                  variant="secondary"
                  onClick={() => handleCheckFirst(close)}
                  disabled={committing}
                  className="h-11 flex-1 sm:flex-none"
                >
                  {preview.hasIssues ? "Cek Data Dulu" : "Batal"}
                </Button>
                <Button
                  onClick={() => handleCommit(close)}
                  disabled={committing || cleanTotal === 0}
                  className="h-11 flex-1 sm:flex-none"
                >
                  {committing
                    ? "Menyimpan…"
                    : preview.droppedCount > 0
                      ? `Bersihkan & Simpan (${formatNumber(cleanTotal)})`
                      : `Simpan Data (${formatNumber(cleanTotal)})`}
                </Button>
              </>
            )}
          </DrawerFooter>
        </>
      )}
    </Drawer>
  );
}
