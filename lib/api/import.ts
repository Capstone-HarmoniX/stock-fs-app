"use client";

import { api, apiDownload, ApiError } from "./client";

export type ImportEntity = "products" | "orders" | "stores";
export type PreviewRowStatus = "valid" | "warning" | "dropped";

export interface ImportPreviewRow {
  rowNumber: number;
  status: PreviewRowStatus;
  reasons: string[];
  raw: Record<string, string>;
  summary: string;
}

export interface ImportPreviewData {
  importId: string;
  entity: ImportEntity;
  fileName: string;
  totalRows: number;
  validCount: number;
  warningCount: number;
  droppedCount: number;
  hasIssues: boolean;
  previouslyImportedAt: string | null;
  rows: ImportPreviewRow[];
}

export interface ImportCommitData {
  entity: ImportEntity;
  insertedCount: number;
  stockAddedCount: number;
  totalAddedDus: number;
  skippedCount: number;
  message: string;
}

/** Send the file straight to R2, then have the server check it. */
export async function previewImportFile(entity: ImportEntity, file: File): Promise<ImportPreviewData> {
  const { importId, uploadUrl } = await api.post<{ importId: string; uploadUrl: string }>(`/import/${entity}/uploads`, {
    fileName: file.name,
    sizeBytes: file.size,
  });
  const stored = await fetch(uploadUrl, { method: "PUT", body: file }).catch(() => null);
  if (!stored?.ok) throw new ApiError("27", "File gagal diunggah ke penyimpanan. Coba lagi.", stored?.status ?? 0);
  return api.post<ImportPreviewData>(`/import/${entity}/preview`, { importId });
}

export async function commitImport(entity: ImportEntity, importId: string): Promise<ImportCommitData> {
  return api.post<ImportCommitData>(`/import/${entity}/commit`, { importId });
}

export async function downloadImportTemplate(entity: ImportEntity, format: "xlsx" | "csv"): Promise<void> {
  const res = await apiDownload(`/import/${entity}/template`, { format });
  const blob = await res.blob();
  const cd = res.headers.get("content-disposition") ?? "";
  const match = cd.match(/filename="([^"]+)"/);
  const filename = match?.[1] ?? `template-${entity}.${format}`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
