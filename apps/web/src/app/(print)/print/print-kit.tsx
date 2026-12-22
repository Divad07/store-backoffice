"use client";

import { Printer } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/page";
import { api } from "@/lib/api";
import { countryName } from "@/lib/countries";
import type { Address } from "@/lib/customers";
import { orderError } from "@/lib/orders";
import { canView } from "@/lib/permissions";

/** The store as every printed page shows it. */
export interface PrintStore {
  name: string;
  address: string[];
  country: string | null;
  email: string | null;
  phone: string | null;
  shipsFrom: string | null;
  /** The tax registration number, e.g. an EIN or a state sales tax permit number. */
  taxId: string | null;
  /** How dates and money are written on paper, e.g. "en-US" (Settings → Languages). */
  locale: string;
  /** At the bottom of invoices and packing slips (Settings → Checkout). */
  note: string | null;
  websiteUrl: string | null;
  /** How to pay, for invoices of unpaid orders (Settings → Payments). */
  paymentInstructions: { name: string; instructions: string }[];
  /** Live policies on the store's website (Settings → Policies). */
  policies: { label: string; url: string }[];
}

/** The store's note and its policies, at the bottom of a sheet. */
export function SheetFooter({ store, policies = false }: { store: PrintStore; policies?: boolean }) {
  const links = policies ? store.policies : [];
  if (!store.note && !links.length) return null;
  return (
    <footer className="mt-8 space-y-2 border-t border-line pt-4 text-center text-muted">
      {store.note && <p className="whitespace-pre-line">{store.note}</p>}
      {links.length > 0 && (
        <p>{links.map((p, i) => <span key={p.url}>{i > 0 && " · "}{p.label}: <span className="text-ink">{p.url.replace(/^https?:\/\//, "")}</span></span>)}</p>
      )}
    </footer>
  );
}

/**
 * Loads what a print page shows for the orders in `?ids=` and opens the print dialog once it is
 * on the page, unless `autoPrint` is false because the page still has to draw something first.
 * Returns the data, or the screen to show instead while it can't be printed yet.
 */
export function usePrintData<T>(endpoint: string, what: string, autoPrint = true): { data: T; screen?: never } | { data?: never; screen: React.ReactNode } {
  const { me } = useSession();
  const ids = useSearchParams().get("ids") ?? "";
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const allowed = canView(me.permissions, "orders");

  useEffect(() => {
    if (!allowed || !ids) return;
    api<T>(`${endpoint}?ids=${encodeURIComponent(ids)}`)
      .then((d) => {
        setData(d);
        if (autoPrint) requestAnimationFrame(() => window.print());
      })
      .catch((e) => setError(orderError(e, `The ${what} couldn't load. Try again.`)));
  }, [endpoint, what, ids, allowed, autoPrint]);

  const shell = (children: React.ReactNode) => ({ screen: <main className="mx-auto max-w-[210mm] p-6">{children}</main> });
  if (!allowed) return shell(<Alert tone="error">You don&apos;t have access to orders.</Alert>);
  if (!ids) return shell(<Alert tone="error">No orders were chosen. Pick some in the orders list and print again.</Alert>);
  if (error) return shell(<Alert tone="error">{error}</Alert>);
  if (!data) return shell(<div className="space-y-3" role="status" aria-label={`Loading ${what}`}><Skeleton className="h-8 w-56" /><Skeleton className="h-96" /></div>);
  return { data };
}

/** The bar above the pages, left off the paper. */
export function PrintToolbar({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-b border-line-soft bg-surface px-6 py-3 print:hidden">
      <div className="text-sm text-muted">{children}</div>
      <Button type="button" className="ml-auto" onClick={() => window.print()}><Printer aria-hidden />Print</Button>
    </div>
  );
}

/** One line each: a postal address as it goes on paper. */
export function addressLines(a: Address, name: string): string[] {
  return [a.recipient ?? name, a.line1, a.line2, [a.postalCode, a.city].filter(Boolean).join(" "), a.region, countryName(a.country)].filter((l): l is string => Boolean(l));
}

/** The store's return address and how to reach it. */
export function storeLines(store: PrintStore, contact = true): string[] {
  return [...store.address, store.country && countryName(store.country), ...(contact ? [store.email, store.phone] : [])].filter((l): l is string => Boolean(l));
}

export function Lines({ lines, className }: { lines: string[]; className?: string }) {
  return (
    <address className={`not-italic leading-relaxed ${className ?? ""}`}>
      {lines.map((line, i) => <span key={i} className="block">{line}</span>)}
    </address>
  );
}

/** A4, one order per sheet. */
export const A4_SHEET =
  "mx-auto mb-6 min-h-[297mm] w-[210mm] max-w-full break-after-page bg-white p-[16mm] text-[13px] text-ink shadow-overlay last:mb-0 last:break-after-auto print:mb-0 print:min-h-0 print:shadow-none";
