"use client";

import { Chip } from "@/components/base/badges/chip";
import { formatRupiah } from "@/lib/format";

export function ApiOrderStatusChip({ status }: { status: "dipesan" | "dikirim" | "dibatalkan" }) {
  if (status === "dikirim") return <Chip color="blue" variant="caption">Terkirim</Chip>;
  if (status === "dibatalkan") return <Chip color="neutral" variant="caption">Batal</Chip>;
  return <Chip color="yellow" variant="caption">Belum dikirim</Chip>;
}

export function ApiPaymentChip({ status, remainingRp }: { status: "lunas" | "bon"; remainingRp?: number }) {
  if (status === "lunas") return <Chip color="lime" variant="caption">Lunas</Chip>;
  return <Chip color="rose" variant="caption">{remainingRp !== undefined ? `Bon ${formatRupiah(remainingRp)}` : "Bon"}</Chip>;
}
