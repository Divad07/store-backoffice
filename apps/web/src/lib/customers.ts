import { ApiError } from "./api";

export interface Address {
  id?: string;
  recipient: string | null;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postalCode: string | null;
  country: string;
}
export interface Note { id: string; text: string; author: string | null; createdAt: string }
export interface Consent {
  id: string;
  subscribed: boolean;
  reason: "staff" | "link" | "bounced" | "complained" | "email_changed";
  /** How they agreed. */
  note: string | null;
  by: string | null;
  createdAt: string;
}
interface CustomerBase {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}
export interface Customer extends CustomerBase {
  /** The first is the default address. */
  addresses: Address[];
  /** Newest first. */
  notes: Note[];
  /** Since when they agree to receive campaigns, or null. */
  subscribedAt: string | null;
  /** Newest first. */
  consents: Consent[];
}
/** A row in the list, with the place of the default address. */
export interface CustomerSummary extends CustomerBase { city: string | null; country: string | null }
export interface CustomerPage { items: CustomerSummary[]; total: number; page: number; pages: number }
export interface Tag { tag: string; count: number }

/** Turn the API's "addresses.1.city: …" into "Address 2: …". */
export function customerError(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  if (err.code !== "VALIDATION_ERROR") return err.message;
  return err.message
    .split("; ")
    .map((m) => m.replace(/^addresses\.(\d+)\.[\w.]+: /, (_, n) => `Address ${Number(n) + 1}: `).replace(/^[\w.]+: /, ""))
    .join(". ");
}
