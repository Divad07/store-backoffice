"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SalesChart } from "@/components/sales-chart";
import { useSession } from "@/components/session-provider";
import { Alert } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import type { CustomerPage } from "@/lib/customers";
import { FULFILMENTS, type Fulfilment, type OrderSummary } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import type { ListPage } from "@/lib/use-list";
import { cn, formatMoney, timeAgo } from "@/lib/utils";
import { FulfilmentBadge, PaymentBadge } from "./orders/order-badges";

/** The API also sends support tickets, but those are samples until Support is built, so they aren't shown. */
interface Summary {
  currency: string;
  /** Oldest day first, the last is today. Null for roles that see neither orders nor reports. */
  salesByDay: { date: string; revenue: number; orders: number; paidOrders: number }[] | null;
  recentOrders: OrderSummary[];
  lowStockCount: number;
  lowStock: { sku: string; productId: string; product: string; stock: number }[];
}
interface OrderCounts { byFulfilment: Record<Fulfilment, number>; deliveredUnpaid: number }

const STEPS = Object.keys(FULFILMENTS) as Fulfilment[];
const PERIODS = [{ value: 7, label: "7 days" }, { value: 14, label: "14 days" }] as const;
const textLink = "text-note font-medium text-primary hover:underline";

/** The list's own totals, so every number is the one you see after clicking it. */
async function countOrders(): Promise<OrderCounts> {
  const total = (filters: string) => api<ListPage<OrderSummary>>(`/orders?pageSize=1&${filters}`).then((p) => p.total);
  const [deliveredUnpaid, ...counts] = await Promise.all([total("fulfilment=delivered&payment=pending"), ...STEPS.map((s) => total(`fulfilment=${s}`))]);
  return { deliveredUnpaid: deliveredUnpaid!, byFulfilment: Object.fromEntries(STEPS.map((s, i) => [s, counts[i]!])) as Record<Fulfilment, number> };
}

export default function DashboardPage() {
  const { me } = useSession();
  const seesOrders = canView(me.permissions, "orders");
  const seesCustomers = canView(me.permissions, "customers");
  const seesCatalog = canView(me.permissions, "catalog");
  const [data, setData] = useState<Summary | null>(null);
  const [counts, setCounts] = useState<OrderCounts | null>(null);
  const [customers, setCustomers] = useState<CustomerPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState<7 | 14>(7);
  const [measure, setMeasure] = useState<"revenue" | "orders">("revenue");

  useEffect(() => {
    api<Summary>("/dashboard/summary").then(setData).catch((e: Error) => setError(e.message));
    // Extras: without them the rest of the dashboard still works.
    if (seesOrders) countOrders().then(setCounts).catch(() => undefined);
    if (seesCustomers) api<CustomerPage>("/customers?pageSize=5").then(setCustomers).catch(() => undefined);
  }, [seesOrders, seesCustomers]);

  if (error) return <Alert tone="error">Home couldn&apos;t load: {error}</Alert>;
  if (!data) return <DashboardSkeleton />;

  const { currency, salesByDay: sales } = data;
  const period = sales?.slice(-days) ?? [];
  // The API sends 14 days, so only the last 7 have a period before them.
  const before = days === 7 && sales && sales.length >= 14 ? sales.slice(-14, -7) : null;
  const sum = (list: typeof period, key: "revenue" | "orders" | "paidOrders") => list.reduce((n, d) => n + d[key], 0);
  const average = (list: typeof period) => (sum(list, "paidOrders") ? sum(list, "revenue") / sum(list, "paidOrders") : null);
  const today = sales?.at(-1);
  const money = (value: number) => formatMoney(value, currency);

  const todo = [
    ...(counts ? [
      { href: "/orders?fulfilment=unfulfilled", count: counts.byFulfilment.unfulfilled, noun: ["order", "orders"], what: "to fulfil" },
      { href: "/orders?payment=pending&fulfilment=delivered", count: counts.deliveredUnpaid, noun: ["order", "orders"], what: "delivered but not paid" },
    ] : []),
    ...(seesCatalog ? [{ href: "/catalog/inventory?stock=low&status=live", count: data.lowStockCount, noun: ["variant", "variants"], what: "low on stock" }] : []),
  ];
  const orderTotal = counts ? STEPS.reduce((n, s) => n + counts.byFulfilment[s], 0) : 0;
  const firstName = me.user.name.split(/\s+/)[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <>
      <h1 className="sr-only">Home</h1>
      <div className="flex flex-wrap items-center gap-1.5">
        {sales && PERIODS.map((p) => (
          <button
            key={p.value}
            type="button"
            aria-pressed={days === p.value}
            onClick={() => setDays(p.value)}
            className={cn("h-7 rounded-control px-2.5 text-sm font-medium", days === p.value ? "bg-surface shadow-[0_0_0_1px_var(--button-border)]" : "hover:bg-line-soft")}
          >
            Last {p.label}
          </button>
        ))}
        <p className="ml-auto text-sm text-muted">
          {greeting}, {firstName}.{" "}
          {today ? <>Today so far: {today.orders} {today.orders === 1 ? "order" : "orders"}, {money(today.revenue)} received.</> : "Here is how the store is doing."}
        </p>
      </div>

      {sales && (
        <section className="card p-3" aria-label="Sales">
          <dl className="flex flex-wrap gap-1">
            <Figure label="Total sales" value={money(sum(period, "revenue"))} now={sum(period, "revenue")} before={before && sum(before, "revenue")} selected={measure === "revenue"} onSelect={() => setMeasure("revenue")} />
            <Figure label="Orders" value={sum(period, "orders").toLocaleString("en")} now={sum(period, "orders")} before={before && sum(before, "orders")} selected={measure === "orders"} onSelect={() => setMeasure("orders")} />
            <Figure label="Average paid order" value={average(period) === null ? "—" : formatPrice(String(average(period)), currency)} now={average(period)} before={before && average(before)} />
            {customers ? (
              <Figure label="Customers in total" value={customers.total.toLocaleString("en")} />
            ) : (
              <Figure label="Paid orders" value={sum(period, "paidOrders").toLocaleString("en")} now={sum(period, "paidOrders")} before={before && sum(before, "paidOrders")} />
            )}
          </dl>
          <div className="px-2 pb-1 pt-4">
            <p className="mb-2 text-note text-muted">{measure === "revenue" ? "Revenue per day, counted on the day an order was paid, before refunds." : "Orders placed per day, without cancelled ones."}</p>
            <SalesChart
              data={period.map((d, i) => ({ date: d.date, value: d[measure], before: before?.[i]?.[measure] }))}
              label={measure === "revenue" ? "Revenue" : "Orders"}
              format={measure === "revenue" ? money : (v) => `${v.toLocaleString("en")} ${v === 1 ? "order" : "orders"}`}
              whole={measure === "orders"}
            />
          </div>
        </section>
      )}

      {todo.length > 0 && (
        <section className="card overflow-hidden" aria-labelledby="todo">
          <h2 id="todo" className="px-3.5 pb-1.5 pt-3.5 text-section">Things to do</h2>
          <ul className="divide-y divide-line-soft text-sm">
            {todo.map((t) => (
              <li key={t.href}>
                <Link href={t.href} className="flex min-h-11 items-center gap-2.5 px-3.5 hover:bg-sunken">
                  <span className={cn("font-semibold", !t.count && "font-medium text-muted")}>{t.count.toLocaleString("en")} {t.count === 1 ? t.noun[0] : t.noun[1]}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{t.what}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {seesOrders && (
        <Panel className="overflow-hidden">
          <PanelHeader title="Latest orders" action={<Link href="/orders" className={textLink}>All orders</Link>} />
          {data.recentOrders.length === 0 ? <p className="p-4 pt-3 text-sm text-muted">No orders yet.</p> : (
            <table className="mt-3 w-full text-sm">
              <thead className="border-y border-line-soft bg-sunken text-left text-xs text-muted">
                <tr>
                  <th className="h-9 pl-4 pr-3 font-medium">Order</th>
                  <th className="px-3 font-medium">Customer</th>
                  <th className="px-3 font-medium max-sm:hidden">Payment</th>
                  <th className="px-3 font-medium max-sm:hidden">Fulfilment</th>
                  <th className="pl-3 pr-4 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {data.recentOrders.map((o) => (
                  <tr key={o.id} className="relative h-10 hover:bg-sunken">
                    {/* The link covers the whole row. */}
                    <td className="whitespace-nowrap pl-4 pr-3"><Link href={`/orders/${o.id}`} className="font-semibold after:absolute after:inset-0">#{o.number}</Link></td>
                    <td className="w-full max-w-0 px-3"><span className="block truncate">{o.customerName}</span><span className="block truncate text-xs text-muted sm:hidden">{FULFILMENTS[o.fulfilment].label}, {timeAgo(o.createdAt)}</span></td>
                    <td className="px-3 max-sm:hidden"><PaymentBadge value={o.payment} /></td>
                    <td className="px-3 max-sm:hidden"><FulfilmentBadge value={o.fulfilment} /></td>
                    <td className="whitespace-nowrap pl-3 pr-4 text-right">{formatPrice(o.total, o.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}

      {((counts && orderTotal > 0) || seesCatalog) && (
        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
          {counts && orderTotal > 0 && (
            <Panel className="p-4" aria-labelledby="steps">
              <h2 id="steps" className="mb-3 text-section">All orders by fulfilment</h2>
              <ul className="space-y-2.5 text-sm">
                {STEPS.map((s) => (
                  <li key={s}>
                    <Link href={`/orders?fulfilment=${s}`} className="group grid grid-cols-[84px_minmax(0,1fr)_40px] items-center gap-3">
                      <span className="group-hover:underline">{FULFILMENTS[s].label}</span>
                      <span className="h-2 rounded-full bg-line-soft"><span className="block h-full rounded-full bg-primary" style={{ width: `${(counts.byFulfilment[s] / orderTotal) * 100}%` }} /></span>
                      <span className="text-right">{counts.byFulfilment[s].toLocaleString("en")}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          {seesCatalog && (
            <Panel className="p-4" aria-labelledby="stock">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h2 id="stock" className="text-section">Lowest stock</h2>
                <Link href="/catalog/inventory?stock=low&status=live" className={textLink}>See all</Link>
              </div>
              {data.lowStock.length === 0 ? <p className="text-sm text-muted">Nothing on sale is running low.</p> : (
                <ul className="divide-y divide-line-soft text-sm">
                  {data.lowStock.map((s) => (
                    <li key={s.sku} className="relative flex items-center gap-3 py-2">
                      <span className="min-w-0 flex-1">
                        <Link href={`/catalog/inventory?q=${encodeURIComponent(s.sku)}`} className="block truncate after:absolute after:inset-0 hover:underline">{s.product}</Link>
                        <span className="block truncate text-xs text-muted">{s.sku}</span>
                      </span>
                      <span className="font-medium text-danger">{s.stock === 0 ? "Sold out" : `${s.stock} left`}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>
      )}

      {customers && customers.items.length > 0 && (
        <Panel className="overflow-hidden">
          <PanelHeader title="Newest customers" action={<Link href="/customers" className={textLink}>All customers</Link>} />
          <ul className="mt-3 divide-y divide-line-soft border-t border-line-soft text-sm">
            {customers.items.map((c) => (
              <li key={c.id} className="relative flex h-10 items-center gap-4 px-4 hover:bg-sunken">
                <Link href={`/customers/${c.id}`} className="min-w-0 flex-1 truncate font-semibold after:absolute after:inset-0">{c.name}</Link>
                <span className="min-w-0 flex-1 truncate text-muted max-sm:hidden">{c.email ?? c.phone}</span>
                <span className="shrink-0 text-note text-muted">{timeAgo(c.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

/** A summary tile. The one that is charted is shaded; a tile that can be charted is a button. */
function Figure({ label, value, now, before, selected, onSelect }: { label: string; value: string; now?: number | null; before?: number | null; selected?: boolean; onSelect?: () => void }) {
  const change = now != null && before ? Math.round(((now - before) / before) * 100) : null;
  const inner = (
    <>
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-lg font-bold">{value}</span>
        {change !== null && (
          <span className={cn("text-xs font-medium", change < 0 ? "text-danger" : "text-success")} title="Compared with the 7 days before">
            {change < 0 ? "↘" : change > 0 ? "↗" : "→"} {Math.abs(change)}%
          </span>
        )}
      </dd>
    </>
  );
  const box = cn("min-w-0 flex-1 basis-40 rounded-control px-3 py-2.5 text-left", selected && "bg-canvas");
  return onSelect ? (
    <button type="button" aria-pressed={selected} onClick={onSelect} className={cn(box, !selected && "hover:bg-sunken")}>{inner}</button>
  ) : (
    <div className={box}>{inner}</div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading home">
      <Skeleton className="h-7 w-48" />
      <Panel className="space-y-5 p-4">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>
        <Skeleton className="h-56" />
      </Panel>
      <Skeleton className="h-40 rounded-panel" />
    </div>
  );
}
