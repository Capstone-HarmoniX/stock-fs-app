/* Business time is Asia/Jakarta (UTC+7, no DST). Calendar dates are
   YYYY-MM-DD strings; timestamps go out as ISO 8601 with +07:00. */

const OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

/** Calendar date in Jakarta for an instant. */
export function jakartaDate(at: Date): string {
  return new Date(at.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** ISO 8601 in Jakarta time, e.g. 2026-11-18T09:00:00+07:00. */
export function jakartaIso(at: Date | null | undefined): string | null {
  if (!at) return null;
  return new Date(at.getTime() + OFFSET_MS).toISOString().slice(0, 19) + "+07:00";
}

/** Instant for a Jakarta calendar date + hour (used by the seed). */
export function jakartaAt(date: string, hour = 0, minute = 0): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour, minute) - OFFSET_MS);
}

const toUtc = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

export function addDays(date: string, days: number): string {
  return new Date(toUtc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(date: string): number {
  return new Date(toUtc(date)).getUTCDay();
}

/** Monday of the week containing `date`. */
export function mondayOf(date: string): string {
  return addDays(date, -((weekday(date) + 6) % 7));
}
