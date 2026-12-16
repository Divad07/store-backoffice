"use client";

import { ArrowDownRight, ArrowUpRight, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SalesChart } from "@/components/sales-chart";
import { useSession } from "@/components/session-provider";
import { Alert } from "@/components/ui/form";
import { PageHeader, Segmented, Skeleton } from "@/components/ui/page";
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
const MEASURES = [{ value: "revenue", label: "Revenue" }, { value: "orders", label: "Orders" }] as const;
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

  if (error) return <Alert tone="error">The dashboard couldn&apos;t load: {error}</Alert>;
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
      { href: "/orders?fulfilment=unfulfilled", label: "Orders to fulfil", count: counts.byFulfilment.unfulfilled },
      { href: "/orders?payment=pending&fulfilment=delivered", label: "Delivered but not paid", count: counts.deliveredUnpaid },
    ] : []),
    ...(seesCatalog ? [{ href: "/catalog/inventory?stock=low&status=live", label: "Variants low on stock", count: data.lowStockCount }] : []),
  ];
  const orderTotal = counts ? STEPS.reduce((n, s) => n + counts.byFulfilment[s], 0) : 0;
  const hasSide = todo.length > 0 || seesCatalog;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={today && <>Today so far: {today.orders} {today.orders === 1 ? "order" : "orders"}, {money(today.revenue)} received</>}
        actions={sales && <Segmented label="Period" options={PERIODS} value={days} onChange={setDays} />}
      />

      {sales && (
        <Panel>
          <dl className="grid grid-cols-2 border-b border-line lg:grid-cols-4 lg:divide-x lg:divide-line">
            <Figure label="Revenue" value={money(sum(period, "revenue"))} now={sum(period, "revenue")} before={before && sum(before, "revenue")} days={days} />
            <Figure label="Orders" value={sum(period, "orders").toLocaleString("en")} now={sum(period, "orders")} before={before && sum(before, "orders")} days={days} />
            <Figure label="Average paid order" value={average(period) === null ? "—" : formatPrice(String(average(period)), currency)} now={average(period)} before={before && average(before)} days={days} />
            {customers ? (
              <Figure label="Customers" value={customers.total.toLocaleString("en")} note="In total" />
            ) : (
              <Figure label="Paid orders" value={sum(period, "paidOrders").toLocaleString("en")} now={sum(period, "paidOrders")} before={before && sum(before, "paidOrders")} days={days} />
            )}
          </dl>
          <div className="px-5 pb-4 pt-4">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-section">{measure === "revenue" ? "Revenue per day" : "Orders per day"}</h2>
                <p className="text-note text-muted">{measure === "revenue" ? "Counted on the day an order was paid, before refunds." : "Orders placed that day, without cancelled ones."}</p>
              </div>
              <Segmented label="Show" options={MEASURES} value={measure} onChange={setMeasure} />
            </div>
            <SalesChart
              data={period.map((d, i) => ({ date: d.date, value: d[measure], before: before?.[i]?.[measure] }))}
              label={measure === "revenue" ? "Revenue" : "Orders"}
              format={measure === "revenue" ? money : (v) => `${v.toLocaleString("en")} ${v === 1 ? "order" : "orders"}`}
              whole={measure === "orders"}
            />
          </div>
        </Panel>
      )}

      <div className={cn("grid grid-cols-1 items-start gap-6", hasSide && (seesOrders || seesCustomers) && "xl:grid-cols-[minmax(0,1fr)_360px]")}>
        {(seesOrders || seesCustomers) && (
          <div className="min-w-0 space-y-6">
            {seesOrders && (
              <Panel>
                <PanelHeader title="Latest orders" action={<Link href="/orders" className={textLink}>All orders</Link>} />
                {data.recentOrders.length === 0 ? <p className="p-5 pt-3 text-sm text-muted">No orders yet.</p> : (
                  <table className="mt-2 w-full text-sm">
                    <thead className="border-y border-line-soft bg-canvas text-left text-xs text-muted">
                      <tr>
                        <th className="h-8 pl-5 pr-3 font-medium">Order</th>
                        <th className="px-3 font-medium">Customer</th>
                        <th className="px-3 font-medium max-sm:hidden">Payment</th>
                        <th className="px-3 font-medium max-sm:hidden">Delivery</th>
                        <th className="pl-3 pr-5 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-soft">
                      {data.recentOrders.map((o) => (
                        <tr key={o.id} className="relative h-11 hover:bg-canvas">
                          {/* The link covers the whole row. */}
                          <td className="whitespace-nowrap pl-5 pr-3"><Link href={`/orders/${o.id}`} className="font-medium after:absolute after:inset-0">#{o.number}</Link></td>
                          <td className="w-full max-w-0 px-3"><span className="block truncate">{o.customerName}</span><span className="block truncate text-xs text-muted sm:hidden">{FULFILMENTS[o.fulfilment].label}, {timeAgo(o.createdAt)}</span></td>
                          <td className="px-3 max-sm:hidden"><PaymentBadge value={o.payment} /></td>
                          <td className="px-3 max-sm:hidden"><FulfilmentBadge value={o.fulfilment} /></td>
                          <td className="whitespace-nowrap pl-3 pr-5 text-right">{formatPrice(o.total, o.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
            )}
            {customers && customers.items.length > 0 && (
              <Panel>
                <PanelHeader title="Newest customers" action={<Link href="/customers" className={textLink}>All customers</Link>} />
                <ul className="mt-2 divide-y divide-line-soft border-t border-line-soft text-sm">
                  {customers.items.map((c) => (
                    <li key={c.id} className="relative flex h-11 items-center gap-4 px-5 hover:bg-canvas">
                      <Link href={`/customers/${c.id}`} className="min-w-0 flex-1 truncate font-medium after:absolute after:inset-0">{c.name}</Link>
                      <span className="min-w-0 flex-1 truncate text-muted max-sm:hidden">{c.email ?? c.phone}</span>
                      <span className="shrink-0 text-note text-muted">{timeAgo(c.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>
        )}

        {hasSide && (
          <div className="min-w-0 space-y-6">
            {todo.length > 0 && (
              <section aria-labelledby="todo">
                <h2 id="todo" className="text-section">Needs attention</h2>
                <ul className="mt-2 divide-y divide-line border-y border-line text-sm">
                  {todo.map((t) => (
                    <li key={t.href}>
                      <Link href={t.href} className="group flex h-11 items-center gap-3">
                        <span className="min-w-0 flex-1 truncate group-hover:underline">{t.label}</span>
                        <span className={cn("font-semibold", !t.count && "font-normal text-muted")}>{t.count.toLocaleString("en")}</span>
                        <ChevronRight className="size-4 text-faint" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {counts && orderTotal > 0 && (
              <section aria-labelledby="steps">
                <h2 id="steps" className="text-section">All orders by delivery</h2>
                <ul className="mt-3 space-y-2.5 text-note">
                  {STEPS.map((s) => (
                    <li key={s}>
                      <Link href={`/orders?fulfilment=${s}`} className="group grid grid-cols-[84px_minmax(0,1fr)_40px] items-center gap-3">
                        <span className="text-ink-soft group-hover:underline">{FULFILMENTS[s].label}</span>
                        <span className="h-2 rounded-full bg-line-soft"><span className="block h-full rounded-full bg-primary" style={{ width: `${(counts.byFulfilment[s] / orderTotal) * 100}%` }} /></span>
                        <span className="text-right">{counts.byFulfilment[s].toLocaleString("en")}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {seesCatalog && (
              <section aria-labelledby="stock">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="stock" className="text-section">Lowest stock</h2>
                  <Link href="/catalog/inventory?stock=low&status=live" className={textLink}>See all</Link>
                </div>
                {data.lowStock.length === 0 ? <p className="mt-2 text-sm text-muted">Nothing on sale is running low.</p> : (
                  <ul className="mt-2 divide-y divide-line border-y border-line text-sm">
                    {data.lowStock.map((s) => (
                      <li key={s.sku} className="relative flex items-center gap-3 py-2">
                        <span className="min-w-0 flex-1">
                          <Link href={`/catalog/inventory?q=${encodeURIComponent(s.sku)}`} className="block truncate after:absolute after:inset-0 hover:underline">{s.product}</Link>
                          <span className="block truncate text-xs text-muted">{s.sku}</span>
                        </span>
                        <span className={cn("font-medium", s.stock === 0 ? "text-danger" : "text-warning")}>{s.stock === 0 ? "Sold out" : `${s.stock} left`}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** A number and, when there is an earlier period to compare with, how it changed. */
function Figure({ label, value, note, now, before, days }: { label: string; value: string; note?: string; now?: number | null; before?: number | null; days?: number }) {
  const change = now != null && before ? Math.round(((now - before) / before) * 100) : null;
  const Icon = (change ?? 0) < 0 ? ArrowDownRight : ArrowUpRight;
  return (
    <div className="px-5 py-4">
      <dt className="text-note text-muted">{label}</dt>
      <dd className="mt-0.5 text-title">{value}</dd>
      <dd className="mt-0.5 text-note text-muted">
        {change === null ? note ?? (days === 7 ? "Nothing to compare with yet" : `Last ${days} days`) : change === 0 ? "Same as the 7 days before" : (
          <span className="inline-flex flex-wrap items-center gap-x-1">
            <span className={cn("inline-flex items-center gap-0.5 font-medium", change < 0 ? "text-danger" : "text-success")}><Icon className="size-3.5" aria-hidden />{change > 0 && "+"}{change}%</span>
            from the 7 days before
          </span>
        )}
      </dd>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading dashboard">
      <Skeleton className="h-8 w-40" />
      <Panel className="space-y-5 p-5">
        <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-14" />)}</div>
        <Skeleton className="h-56" />
      </Panel>
      <Skeleton className="h-64" />
    </div>
  );
}
