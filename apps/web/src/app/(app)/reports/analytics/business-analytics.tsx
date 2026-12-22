"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { SalesChart } from "@/components/sales-chart";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Select } from "@/components/ui/form";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/page";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { CHANNELS, type Channel } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { cn } from "@/lib/utils";

/** Amounts are texts in the store's currency, exact to the cent. */
interface Figures { orders: number; total: string; refunds: string; net: string; averageOrder: string; customers: number; newCustomers: number; returningCustomers: number }
interface Analytics {
  from: string;
  to: string;
  /** The same days a year earlier. */
  compareFrom: string;
  compareTo: string;
  currency: string;
  timezone: string;
  totals: Figures;
  before: Figures;
  /** Oldest first, every month of the period. `before` is the same month a year earlier. */
  months: (Figures & { month: string; before: { month: string; orders: number; net: string; averageOrder: string; customers: number } })[];
  /** Best sellers first, at most 10; `productCount` is how many products sold. `units` has one number per month. */
  products: { id: string; title: string; orders: number; quantity: number; sales: string; share: number; salesBefore: string | null; units: number[]; deleted: boolean }[];
  productCount: number;
  otherCurrencyOrders: number;
}

const PERIODS = { "12m": "Last 12 months", this_year: "This year", last_year: "Last year", "24m": "Last 24 months" };
const METRICS = ["net", "orders", "averageOrder", "customers"] as const;
type Metric = (typeof METRICS)[number];
const FILTERS = ["period", "channel"];

const monthName = (month: string, year = true) => new Date(`${month}-01T00:00:00`).toLocaleDateString("en-GB", year ? { month: "short", year: "numeric" } : { month: "short" });
/** "Jan – Dec 2026", or "Jan 2025 – Dec 2026" across years. */
const span = (from: string, to: string) => (from.slice(0, 4) === to.slice(0, 4) ? `${monthName(from.slice(0, 7), false)} – ${monthName(to.slice(0, 7))}` : `${monthName(from.slice(0, 7))} – ${monthName(to.slice(0, 7))}`);
const count = (value: number) => value.toLocaleString("en");
const rate = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
/** Percent change, or null when there is nothing to compare with. */
const change = (now: number, before: number) => (before ? Math.round(((now - before) / before) * 100) : null);

const head = "h-10 whitespace-nowrap px-3 text-xs font-medium text-muted first:pl-4 last:pr-4";
const cell = "h-10 whitespace-nowrap px-3 first:pl-4 last:pr-4";

export function BusinessAnalytics() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "reports");
  const router = useRouter();
  const search = useSearchParams();
  const value = (name: string) => search.get(name) ?? "";
  const query = new URLSearchParams(FILTERS.flatMap((name) => (value(name) ? [[name, value(name)]] : []))).toString();
  const metric: Metric = (METRICS as readonly string[]).includes(value("chart")) ? (value("chart") as Metric) : "net";

  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    // A slow answer to an earlier choice must not replace a newer one.
    let current = true;
    setLoading(true);
    api<Analytics>(`/reports/analytics?${query}`)
      .then((report) => { if (current) { setData(report); setError(null); } })
      .catch((e: Error) => { if (current) { setData(null); setError(e.message); } })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [allowed, query]);

  if (!allowed) return <ModulePlaceholder moduleKey="reports" href="/reports/analytics" />;

  /** Everything chosen lives in the address, so a view can be bookmarked or sent to a colleague. */
  function go(changes: Record<string, string>) {
    const next = new URLSearchParams(search.toString());
    for (const [name, v] of Object.entries(changes)) if (v) next.set(name, v); else next.delete(name);
    router.push(next.size ? `/reports/analytics?${next}` : "/reports/analytics", { scroll: false });
  }

  const money = (amount: string) => formatPrice(amount, data?.currency ?? me.currency);
  const nothing = data && !data.totals.orders && !Number(data.totals.refunds) && !data.totals.customers;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Business analytics"
        description={data
          ? `${span(data.from, data.to)}${data.to.slice(8) !== lastDay(data.to) ? " (to date)" : ""}, compared with ${span(data.compareFrom, data.compareTo)}, in the store's time zone (${data.timezone})`
          : "Trends over longer periods: sales, customers and best-selling products"}
        actions={data && !loading && <Button variant="secondary" asChild><a href={`/api/reports/analytics/export?${query}`} download>Export months</a></Button>}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Period" className="w-44" value={value("period") || "12m"} onChange={(e) => go({ period: e.target.value === "12m" ? "" : e.target.value })}>
          {Object.entries(PERIODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Select aria-label="Sales channel" className="w-40" value={value("channel")} onChange={(e) => go({ channel: e.target.value })}>
          <option value="">All channels</option>
          {(Object.keys(CHANNELS) as Channel[]).map((c) => <option key={c} value={c}>{CHANNELS[c]}</option>)}
        </Select>
      </div>

      {error && <Alert tone="error">The analytics couldn&apos;t load: {error}</Alert>}
      {data && data.otherCurrencyOrders > 0 && (
        <Alert tone="warning">
          {count(data.otherCurrencyOrders)} {data.otherCurrencyOrders === 1 ? "order" : "orders"} paid in another currency {data.otherCurrencyOrders === 1 ? "is" : "are"} left out of the sales figures.
        </Alert>
      )}

      {!data ? !error && (
        <div role="status" aria-label="Loading the analytics" className="flex flex-col gap-4">
          <Skeleton className="h-80" />
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      ) : nothing ? (
        <section className="card">
          <EmptyState title="Nothing to show for this period">Sales show up here once orders are marked as paid. Try a longer period{value("channel") && " or another channel"}.</EmptyState>
        </section>
      ) : (
        <div className={cn("flex flex-col gap-4 transition-opacity", loading && "opacity-50")} aria-busy={loading}>
          <section className="card p-2" aria-label="Totals for the period">
            <dl className="flex flex-wrap gap-1">
              <Figure label="Net sales" hint="Paid orders less refunds" value={money(data.totals.net)} now={Number(data.totals.net)} before={Number(data.before.net)} selected={metric === "net"} onSelect={() => go({ chart: "" })} />
              <Figure label="Paid orders" hint="Orders marked as paid in the period" value={count(data.totals.orders)} now={data.totals.orders} before={data.before.orders} selected={metric === "orders"} onSelect={() => go({ chart: "orders" })} />
              <Figure label="Average order value" hint="Total sales divided by paid orders, before refunds" value={money(data.totals.averageOrder)} now={Number(data.totals.averageOrder)} before={Number(data.before.averageOrder)} selected={metric === "averageOrder"} onSelect={() => go({ chart: "averageOrder" })} />
              <Figure label="Customers" hint="Customers who placed an order, without guests and cancelled orders" value={count(data.totals.customers)} now={data.totals.customers} before={data.before.customers} selected={metric === "customers"} onSelect={() => go({ chart: "customers" })} />
              <Figure
                label="Returning customer rate"
                hint="Share of customers who placed an order that wasn't their first"
                value={`${rate(data.totals.returningCustomers, data.totals.customers)}%`}
                now={rate(data.totals.returningCustomers, data.totals.customers)}
                before={rate(data.before.returningCustomers, data.before.customers)}
              />
            </dl>
            <div className="px-2 pb-2 pt-3">
              <SalesChart
                unit="month"
                whole={metric === "orders" || metric === "customers"}
                label={{ net: "Net sales", orders: "Paid orders", averageOrder: "Average order value", customers: "Customers" }[metric]}
                format={metric === "orders" || metric === "customers" ? count : (v) => money(String(v))}
                data={data.months.map((m) => ({
                  date: `${m.month}-01`,
                  value: metric === "orders" || metric === "customers" ? m[metric] : Number(m[metric]),
                  before: metric === "orders" || metric === "customers" ? m.before[metric] : Number(m.before[metric]),
                }))}
                table={false}
              />
            </div>
          </section>

          <div className="grid items-start gap-4 xl:grid-cols-3">
            <BestSellers data={data} money={money} />
            <CustomersCard data={data} />
          </div>

          <MonthTable data={data} money={money} />
        </div>
      )}
    </div>
  );
}

/** The last day of the month of a YYYY-MM-DD date, as two digits. */
function lastDay(iso: string) {
  return String(new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 0)).getUTCDate()).padStart(2, "0");
}

function Trend({ value }: { value: number | null }) {
  if (value === null) return null;
  return (
    <span className={cn("text-xs font-medium", value < 0 ? "text-danger" : "text-success")} title="Compared with the same period a year earlier">
      {value < 0 ? "↘" : value > 0 ? "↗" : "→"} {Math.abs(value)}%
    </span>
  );
}

/** A summary tile, as on Home. The one that is charted is shaded; a tile that can be charted is a button. */
function Figure({ label, hint, value, now, before, selected, onSelect }: { label: string; hint: string; value: string; now: number; before: number; selected?: boolean; onSelect?: () => void }) {
  const inner = (
    <>
      <dt className="text-xs font-medium text-muted"><span title={hint} className="underline decoration-line-strong decoration-dotted underline-offset-4">{label}</span><span className="sr-only">. {hint}</span></dt>
      <dd className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-lg font-bold">{value}</span>
        <Trend value={change(now, before)} />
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

/** Units sold per month as a small line, so a product's trend shows at a glance. */
function Sparkline({ units, label }: { units: number[]; label: string }) {
  const w = 72, h = 24;
  const max = Math.max(...units, 1);
  const x = (i: number) => (units.length === 1 ? w / 2 : (i / (units.length - 1)) * (w - 4) + 2);
  const y = (v: number) => h - 3 - (v / max) * (h - 6);
  const path = units.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className="inline-block align-middle">
      <path d={path} fill="none" stroke="var(--color-primary)" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(units.length - 1)} cy={y(units.at(-1) ?? 0)} r="2.2" fill="var(--color-primary)" />
    </svg>
  );
}

function BestSellers({ data, money }: { data: Analytics; money: (amount: string) => string }) {
  return (
    <section className="card overflow-hidden xl:col-span-2" aria-labelledby="best-sellers">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line-soft px-4 py-3">
        <h2 id="best-sellers" className="text-section">Best-selling products</h2>
        <p className="text-note text-muted">All variants together. Price times quantity, before order discounts and refunds.</p>
      </div>
      {!data.products.length ? (
        <p className="px-4 py-14 text-center text-sm text-muted">No products were sold in this period.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line-soft bg-sunken">
              <tr>
                <th scope="col" className={cn(head, "w-8 text-right")}>#</th>
                <th scope="col" className={cn(head, "text-left")}>Product</th>
                <th scope="col" className={cn(head, "text-left")}>Trend</th>
                <th scope="col" className={cn(head, "text-right")}>Units</th>
                <th scope="col" className={cn(head, "text-right")}>Sales</th>
                <th scope="col" className={cn(head, "text-left")}>Share</th>
                <th scope="col" className={cn(head, "text-right")} title="Product sales compared with the same period a year earlier">vs last year</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {data.products.map((p, i) => (
                <tr key={p.id} className="hover:bg-sunken">
                  <td className={cn(cell, "text-right text-muted")}>{i + 1}</td>
                  <th scope="row" className={cn(cell, "w-full min-w-36 whitespace-normal py-1.5 text-left font-semibold")}>
                    {p.title}
                    {p.deleted && <span className="ml-1.5 font-normal text-muted">(deleted)</span>}
                  </th>
                  <td className={cell}><Sparkline units={p.units} label={`Units of ${p.title} per month: ${p.units.join(", ")}`} /></td>
                  <td className={cn(cell, "text-right")}>{count(p.quantity)}</td>
                  <td className={cn(cell, "text-right font-medium")}>{money(p.sales)}</td>
                  <td className={cell}>
                    <span className="flex items-center gap-2">
                      <span className="h-1.5 w-10 overflow-hidden rounded-full bg-sunken" aria-hidden><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, p.share)}%` }} /></span>
                      <span className="text-note text-muted">{p.share}%</span>
                    </span>
                  </td>
                  <td className={cn(cell, "text-right")}>
                    {p.salesBefore === null ? <span className="text-note text-muted">New</span> : <Trend value={change(Number(p.sales), Number(p.salesBefore))} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.productCount > data.products.length && (
        <p className="border-t border-line-soft px-4 py-3 text-note text-muted">The {data.products.length} best sellers of {count(data.productCount)} products sold. Sales reports list every variant.</p>
      )}
    </section>
  );
}

/** New and returning customers per month as stacked bars. */
function CustomersCard({ data }: { data: Analytics }) {
  const { customers, newCustomers, returningCustomers } = data.totals;
  const max = Math.max(...data.months.map((m) => m.newCustomers + m.returningCustomers), 1);
  return (
    <section className="card p-4" aria-labelledby="customers-heading">
      <h2 id="customers-heading" className="text-section">Customers</h2>
      <dl className="mt-3 grid grid-cols-3 gap-2">
        <div><dt className="text-xs font-medium text-muted">Customers</dt><dd className="text-lg font-bold">{count(customers)}</dd></div>
        <div><dt className="text-xs font-medium text-muted">New</dt><dd className="text-lg font-bold">{count(newCustomers)}</dd></div>
        <div><dt className="text-xs font-medium text-muted">Returning</dt><dd className="text-lg font-bold">{count(returningCustomers)}</dd></div>
      </dl>
      <div className="mt-4 flex h-36 items-end gap-1" role="img" aria-label={`New and returning customers per month. ${data.months.map((m) => `${monthName(m.month)}: ${m.newCustomers} new, ${m.returningCustomers} returning`).join(". ")}`}>
        {data.months.map((m) => (
          <div key={m.month} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${monthName(m.month)}: ${m.newCustomers} new, ${m.returningCustomers} returning`}>
            <div className="rounded-t-sm bg-primary" style={{ height: `${(m.returningCustomers / max) * 100}%` }} />
            <div className={cn("bg-[#a8c7ef]", !m.returningCustomers && "rounded-t-sm")} style={{ height: `${(m.newCustomers / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted" aria-hidden>
        <span>{monthName(data.months[0]!.month)}</span>
        <span>{monthName(data.months.at(-1)!.month)}</span>
      </div>
      <ul className="mt-3 flex gap-4 text-xs text-muted">
        <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-primary" aria-hidden />Returning</li>
        <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[#a8c7ef]" aria-hidden />New</li>
      </ul>
      <p className="pt-3 text-note text-muted">New: first order ever placed that month. Returning: placed an order that wasn&apos;t their first. Someone can be both in the month they first come back.</p>
    </section>
  );
}

/** Newest month first, with the totals on top. */
function MonthTable({ data, money }: { data: Analytics; money: (amount: string) => string }) {
  const minus = (amount: string) => (Number(amount) ? `−${money(amount)}` : money(amount));
  const row = (f: Figures) => (
    <>
      <td className={cn(cell, "text-right")}>{count(f.orders)}</td>
      <td className={cn(cell, "text-right")}>{money(f.total)}</td>
      <td className={cn(cell, "text-right")}>{minus(f.refunds)}</td>
      <td className={cn(cell, "text-right font-semibold")}>{money(f.net)}</td>
      <td className={cn(cell, "text-right")}>{money(f.averageOrder)}</td>
      <td className={cn(cell, "text-right")}>{count(f.customers)}</td>
      <td className={cn(cell, "text-right")}>{count(f.newCustomers)}</td>
      <td className={cn(cell, "text-right")}>{count(f.returningCustomers)}</td>
    </>
  );
  return (
    <section className="card overflow-hidden" aria-labelledby="by-month">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line-soft px-4 py-3">
        <h2 id="by-month" className="text-section">By month</h2>
        <p className="text-note text-muted">Sales count in the month an order was paid, refunds in the month they were made. Tax is included.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line-soft bg-sunken">
            <tr>
              <th scope="col" className={cn(head, "text-left")}>Month</th>
              {["Paid orders", "Total sales", "Refunds", "Net sales", "Avg. order", "Customers", "New", "Returning", "Net a year earlier"].map((label) => <th key={label} scope="col" className={cn(head, "text-right")}>{label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            <tr className="font-semibold">
              <th scope="row" className={cn(cell, "text-left font-semibold")}>Total</th>
              {row(data.totals)}
              <td className={cn(cell, "text-right")}>{money(data.before.net)}</td>
            </tr>
            {[...data.months].reverse().map((m) => (
              <tr key={m.month} className={cn("hover:bg-sunken", !m.orders && !Number(m.refunds) && !m.customers && "text-muted")}>
                <th scope="row" className={cn(cell, "text-left font-normal")}>{monthName(m.month)}</th>
                {row(m)}
                <td className={cn(cell, "text-right text-muted")}>
                  <span className="mr-2">{money(m.before.net)}</span>
                  <Trend value={change(Number(m.net), Number(m.before.net))} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
