import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** The names added in globals.css, so a later size or radius replaces an earlier one. */
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ["title", "section", "note"], radius: ["control", "panel"], shadow: ["control", "overlay"] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatMoney(value: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: value % 1 === 0 ? 0 : 2 }).format(value);
}

export function formatDateTime(value: string | Date | null | undefined) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

/** An ISO time as the local "2026-12-15T09:30" a date field needs. */
export function toLocal(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** `locale` is for what customers see, such as printed papers (Settings → Languages); the back office itself writes dates as en-GB. */
export function formatDate(value: string | Date, locale = "en-GB") {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(value));
}

/** "Today at 9:41 am", "Yesterday at …", a weekday within the week, then "12 Dec at …" (with the year if it isn't this one). */
export function formatWhen(value: string | Date) {
  const d = new Date(value);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true }).format(d);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const daysAgo = Math.round((startOf(new Date()) - startOf(d)) / 86_400_000);
  const day =
    daysAgo === 0 ? "Today"
    : daysAgo === 1 ? "Yesterday"
    : daysAgo > 1 && daysAgo < 7 ? new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(d)
    : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) }).format(d);
  return `${day} at ${time}`;
}

/** "December 15, 2026 at 9:41 am", for the line under a record's title. */
export function formatPlaced(value: string | Date) {
  const d = new Date(value);
  const day = new Intl.DateTimeFormat("en-US", { dateStyle: "long" }).format(d);
  return `${day} at ${new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true }).format(d)}`;
}

/** "9 months", for how long someone has been a customer. */
export function formatDuration(since: string | Date) {
  const [from, now] = [new Date(since), new Date()];
  const text = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  const months = (now.getFullYear() - from.getFullYear()) * 12 + now.getMonth() - from.getMonth() - (now.getDate() < from.getDate() ? 1 : 0);
  if (months >= 12) return text(Math.floor(months / 12), "year");
  if (months >= 1) return text(months, "month");
  const days = Math.floor((now.getTime() - from.getTime()) / 86_400_000);
  return days < 1 ? "less than a day" : text(days, "day");
}

export function timeAgo(value: string | Date) {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

/** Short, readable device name from a user agent string. */
export function describeDevice(ua?: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : null;
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? ua.slice(0, 40);
}
