"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import type { CustomerSummary } from "@/lib/customers";
import type { OrderSummary } from "@/lib/orders";
import { ALL_NAV, canView } from "@/lib/permissions";
import { ticketName, type TicketSummary } from "@/lib/tickets";
import type { ListPage } from "@/lib/use-list";
import { cn } from "@/lib/utils";
import { CustomersIcon, OrdersIcon, ProductsIcon, SupportIcon, type NavIcon } from "./nav-icons";
import { useSession } from "./session-provider";

interface Hit { href: string; title: string; detail?: string; icon: NavIcon }
interface Found { query: string; groups: { label: string; hits: Hit[] }[]; failed: boolean }
interface ProductHit { id: string; title: string; sku: string | null; variantCount: number }

/** Finds orders, customers, products and tickets with the same searches as their lists, and screens by name. Only asks for what the role may see. */
export function GlobalSearch({ onClose }: { onClose: () => void }) {
  const { me } = useSession();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [at, setAt] = useState(0);
  const query = text.trim();

  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    input.current?.focus();
    return () => el?.close();
  }, []);

  useEffect(() => {
    if (!query) return setFound(null);
    let current = true;
    const timer = setTimeout(async () => {
      const q = `pageSize=5&q=${encodeURIComponent(query)}`;
      const searches: { label: string; run: () => Promise<Hit[]> }[] = [];
      if (canView(me.permissions, "orders")) searches.push({ label: "Orders", run: async () =>
        (await api<ListPage<OrderSummary>>(`/orders?${q}`)).items.map((o) => ({ href: `/orders/${o.id}`, title: `#${o.number} ${o.customerName}`, detail: formatPrice(o.total, o.currency), icon: OrdersIcon })) });
      if (canView(me.permissions, "customers")) searches.push({ label: "Customers", run: async () =>
        (await api<ListPage<CustomerSummary>>(`/customers?${q}`)).items.map((c) => ({ href: `/customers/${c.id}`, title: c.name, detail: c.email ?? c.phone ?? undefined, icon: CustomersIcon })) });
      if (canView(me.permissions, "catalog")) searches.push({ label: "Products", run: async () =>
        (await api<ListPage<ProductHit>>(`/catalog/products?${q}`)).items.map((p) => ({ href: `/catalog/${p.id}`, title: p.title, detail: p.sku ?? `${p.variantCount} variants`, icon: ProductsIcon })) });
      if (canView(me.permissions, "support")) searches.push({ label: "Tickets", run: async () =>
        (await api<ListPage<TicketSummary>>(`/support/tickets?${q}`)).items.map((t) => ({ href: `/support/${t.id}`, title: `${ticketName(t)} ${t.subject}`, detail: t.customer.name, icon: SupportIcon })) });
      const results = await Promise.allSettled(searches.map((s) => s.run()));
      // A slow answer to earlier text must not replace a newer one.
      if (!current) return;
      setFound({
        query,
        failed: results.some((r) => r.status === "rejected"),
        groups: results.flatMap((r, i) => (r.status === "fulfilled" && r.value.length ? [{ label: searches[i]!.label, hits: r.value }] : [])),
      });
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [query, me.permissions]);

  const groups = useMemo(() => {
    const screens: Hit[] = ALL_NAV.filter((n) => canView(me.permissions, n.key)).flatMap((n) => [
      { href: n.href, title: n.label, detail: n.planned && "Not built yet", icon: n.icon },
      ...(n.children ?? []).filter((c) => c.href !== n.href).flatMap((c): Hit[] =>
        // A link with tabs is listed as its tabs.
        c.tabs?.map((t) => ({ href: t.href, title: t.label, detail: `${n.label}, ${c.label}`, icon: n.icon }))
          ?? [{ href: c.href, title: c.label, detail: c.planned ? `${n.label}, not built yet` : n.label, icon: n.icon }]),
    ]);
    const matching = query ? screens.filter((s) => `${s.detail ?? ""} ${s.title}`.toLowerCase().includes(query.toLowerCase())).slice(0, 5) : screens;
    return [...(query ? found?.groups ?? [] : []), ...(matching.length ? [{ label: "Go to", hits: matching }] : [])];
  }, [query, found, me.permissions]);
  const hits = groups.flatMap((g) => g.hits);
  const active = Math.min(at, hits.length - 1);
  const searching = Boolean(query) && found?.query !== query;

  useEffect(() => setAt(0), [query]);
  useEffect(() => {
    // In braces because newer browsers return a promise here, which React would take for a cleanup.
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  function open(hit: Hit | undefined) {
    if (!hit) return;
    onClose();
    router.push(hit.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (hits.length) setAt((active + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      // Enter straight after typing would open a result of the earlier text.
      if (!searching) open(hits[active]);
    }
  }

  let index = -1;
  return (
    <dialog
      ref={dialog}
      aria-label="Search the back office"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="mx-auto mb-auto mt-[12vh] w-[min(600px,calc(100vw-24px))] overflow-hidden rounded-panel border-0 bg-surface p-0 text-ink shadow-overlay backdrop:bg-black/40"
    >
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <Search className="size-4 shrink-0 text-faint" aria-hidden />
        <input
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={hits.length ? `${listId}-${active}` : undefined}
          aria-label="Search"
          autoComplete="off"
          placeholder="Order number, customer, product or SKU"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
        />
        <kbd className="font-sans text-xs text-muted">Esc</kbd>
      </div>
      <div id={listId} role="listbox" aria-label="Results" aria-busy={searching} className="max-h-[56vh] overflow-y-auto p-1.5">
        {groups.map((g) => (
          <div key={g.label} role="group" aria-label={g.label}>
            <p className="px-2.5 pb-1 pt-2 text-xs font-medium text-muted" aria-hidden>{g.label}</p>
            {g.hits.map((hit) => {
              const i = ++index;
              const Icon = hit.icon;
              return (
                <div
                  key={`${g.label}-${hit.href}`}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => { if (i !== active) setAt(i); }}
                  onClick={() => open(hit)}
                  className={cn("flex h-9 cursor-pointer items-center gap-2.5 rounded-control px-2.5 text-sm", i === active && "bg-sunken")}
                >
                  <Icon className="size-4 shrink-0 text-faint" aria-hidden />
                  <span className="min-w-0 truncate">{hit.title}</span>
                  {hit.detail && <span className="ml-auto min-w-0 truncate text-note text-muted">{hit.detail}</span>}
                </div>
              );
            })}
          </div>
        ))}
        <p role="status" className="px-2.5 text-note text-muted">
          {searching ? <span className="block py-2">Searching…</span>
            : query && found?.failed ? <span className="block py-2">Part of the search didn&apos;t work. Try again.</span>
            : query && !hits.length ? <span className="block py-6 text-center">Nothing matches “{query}”.</span> : null}
        </p>
      </div>
    </dialog>
  );
}
