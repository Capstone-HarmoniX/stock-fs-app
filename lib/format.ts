export const LOCALE = "id-ID";

const rupiah = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const number = new Intl.NumberFormat(LOCALE);

export const formatRupiah = (n: number) => rupiah.format(n);
export const formatNumber = (n: number) => number.format(n);
export const formatDus = (n: number) => `${number.format(n)} dus`;

/** Parse a YYYY-MM-DD string as a local date (never shifted by timezone). */
export function parseDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export const todayISO = () => toISODate(new Date());

export function formatDate(iso: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) {
  return new Intl.DateTimeFormat(LOCALE, opts).format(iso.length > 10 ? new Date(iso) : parseDate(iso));
}

export function formatDateTime(iso: string) {
  return new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

export function daysBetween(fromISO: string, to: Date = new Date()): number {
  const a = parseDate(fromISO.slice(0, 10));
  const b = parseDate(toISODate(to));
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** Next Wednesday or Friday on or after `from` — the owner's delivery days. */
export function nextDeliveryDays(from: Date = new Date(), count = 4): string[] {
  const days: string[] = [];
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  while (days.length < count) {
    if (d.getDay() === 3 || d.getDay() === 5) days.push(toISODate(d));
    d.setDate(d.getDate() + 1);
  }
  return days;
}

export function relativeDay(iso: string): string {
  const diff = -daysBetween(iso);
  if (diff === 0) return "Hari ini";
  if (diff === 1) return "Besok";
  if (diff === -1) return "Kemarin";
  return formatDate(iso);
}

const rupiahShort = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "IDR", notation: "compact", maximumFractionDigits: 1 });
export const formatRupiahShort = (n: number) => rupiahShort.format(n);
