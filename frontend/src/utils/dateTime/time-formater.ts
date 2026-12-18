import { intlLocale, translate } from "@/i18n";

/** Compact age such as "5m" or "5 Min.", in the language of this browser. */
export function formatRelativeTime(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const minutes = Math.floor(Math.max(0, now - then) / 60000);
  if (minutes < 1) return translate("common", "time.now");
  if (minutes < 60) return translate("common", "time.minutes", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return translate("common", "time.hours", { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 7) return translate("common", "time.days", { count: days });
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return translate("common", "time.weeks", { count: weeks });
  const months = Math.floor(days / 30);
  if (months < 12) return translate("common", "time.months", { count: months });
  return translate("common", "time.years", { count: Math.floor(days / 365) });
}

/** "just now" or "5m ago" — the age as a phrase that stands on its own. */
export function formatTimeAgo(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  if (now - then < 60000) return translate("common", "time.justNow");
  return translate("common", "time.ago", { time: formatRelativeTime(iso, now) });
}

// Zone named, since a bare time reads as local; timeZoneName throws alongside dateStyle/timeStyle.
export function formatAbsoluteDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(intlLocale(), {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "long",
  });
}

export function dayKey(iso: string): string {
  return new Date(iso).toLocaleDateString("en");
}

export function formatDayLabel(
  iso: string,
  now: Date = new Date(),
): { label: string; date: string } {
  const date = new Date(iso);
  const key = dayKey(iso);
  const todayKey = now.toLocaleDateString("en");
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = yesterday.toLocaleDateString("en");
  const locale = intlLocale();

  let label: string;
  if (key === todayKey) label = translate("common", "time.today").toUpperCase();
  else if (key === yesterdayKey) label = translate("common", "time.yesterday").toUpperCase();
  else label = date.toLocaleDateString(locale, { weekday: "long" }).toUpperCase();

  const dateText = date.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return { label, date: dateText };
}
