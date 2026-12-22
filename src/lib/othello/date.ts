/**
 * Local-timezone date key utilities.
 * Always computes YYYY-MM-DD in the user's local timezone (never UTC / toISOString).
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function msUntilLocalMidnight(now: Date = new Date()): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    100,
  );
  return Math.max(1000, nextMidnight.getTime() - now.getTime());
}

export function formatReadableDate(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const [, y, m, d] = match;
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * Server-side validation for client-provided local YYYY-MM-DD date keys.
 * Allows ±1 day relative to current UTC date to cover all timezones (UTC-12 to UTC+14)
 * while preventing arbitrary future/past date spoofing.
 */
export function isValidClientDateKey(dateKey: unknown): dateKey is string {
  if (typeof dateKey !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(parsed)) return false;
  const check = new Date(parsed);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return false;
  }

  const now = new Date();
  const utcToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const diffDays = Math.abs(parsed - utcToday) / (24 * 60 * 60 * 1000);
  return diffDays <= 1;
}
