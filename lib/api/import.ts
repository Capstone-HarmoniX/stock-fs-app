"use client";

import { api, ApiError } from "./client";
import { getSession } from "./session";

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
  entity: ImportEntity;
  fileName: string;
  totalRows: number;
  validCount: number;
  warningCount: number;
  droppedCount: number;
  hasIssues: boolean;
  rows: ImportPreviewRow[];
  cleanRows: Record<string, unknown>[];
}

export interface ImportCommitData {
  entity: ImportEntity;
  insertedCount: number;
  stockAddedCount: number;
  totalAddedDus: number;
  skippedCount: number;
  message: string;
}

export async function previewImportFile(entity: ImportEntity, file: File): Promise<ImportPreviewData> {
  const token = getSession()?.token;
  const form = new FormData();
  form.append("file", file);

  let res: Response;
  try {
    res = await fetch(`/api/v1/import/${entity}/preview`, {
      method: "POST",
      headers: token ? { authorization: `Bearer ${token}` } : undefined,
      body: form,
    });
  } catch {
    throw new ApiError("99", "Tidak bisa terhubung ke server. Coba lagi.", 0);
  }

  let body: { responseCode: string; responseMessage: string; data: ImportPreviewData | null };
  try {
    body = await res.json();
  } catch {
    throw new ApiError("99", "Respons server tidak valid. Coba lagi.", res.status);
  }

  if (body.responseCode !== "00" || !body.data) {
    throw new ApiError(body.responseCode, body.responseMessage, res.status);
  }
  return body.data;
}

export async function commitImportRows(entity: ImportEntity, rows: Record<string, unknown>[]): Promise<ImportCommitData> {
  return api.post<ImportCommitData>(`/import/${entity}/commit`, { rows });
}

export async function downloadImportTemplate(entity: ImportEntity, format: "xlsx" | "csv"): Promise<void> {
  const token = getSession()?.token;
  const res = await fetch(`/api/v1/import/${entity}/template?format=${format}`, {
    method: "GET",
    headers: token ? { authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) {
    throw new ApiError("99", "Gagal mengunduh template.", res.status);
  }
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
