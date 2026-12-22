"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Input, Select } from "@/components/ui/form";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/page";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { CHANNELS, type Channel } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { cn } from "@/lib/utils";

/** Amounts are texts in the store's currency, exact to the cent. */
interface Figures { orders: number; units: number; total: string; refunds: string; net: string; averageOrder: string; customers: number; newCustomers: number }
interface Before { orders: number; net: string; customers: number }
interface Report {
  from: string;
  to: string;
  /** As many days, just before. */
  compareFrom: string;
  compareTo: string;
  currency: string;
  timezone: string;
  totals: Figures & { before: Before };
  /** Every channel, always in the same order. `share` is the percent of total sales, one decimal. */
  channels: (Figures & { channel: Channel; share: number; before: Before })[];
  otherCurrencyOrders: number;
}

const PERIODS = { "7d": "Last 7 days", "30d": "Last 30 days", month: "This month", last_month: "Last month" };
const FILTERS = ["period", "from", "to"];
/**
 * A channel keeps its color whatever the period, in the fixed order of the validated categorical palette.
 * Below 3:1 on white for some, so every color sits next to the channel's name and figures.
 */
const COLORS: Record<Channel, string> = { online_store: "#257de0", instagram: "#f47230", phone: "#00b894", in_person: "#f2a600" };

const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const count = (value: number) => value.toLocaleString("en");
/** Percent change, or null when there is nothing to compare with. */
const change = (now: number, before: number) => (before ? Math.round(((now - before) / Math.abs(before)) * 100) : null);

const head = "h-10 whitespace-nowrap px-3 text-xs font-medium text-muted first:pl-4 last:pr-4";
const cell = "h-10 whitespace-nowrap px-3 first:pl-4 last:pr-4";

export function SalesChannels() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "reports");
  const router = useRouter();
  const search = useSearchParams();
  const value = (name: string) => search.get(name) ?? "";
  const custom = Boolean(value("from") || value("to"));
  const query = new URLSearchParams(FILTERS.flatMap((name) => (value(name) ? [[name, value(name)]] : []))).toString();

  const [data, setData] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    // A slow answer to an earlier choice must not replace a newer one.
    let current = true;
    setLoading(true);
    api<Report>(`/reports/channels?${query}`)
      .then((report) => { if (current) { setData(report); setError(null); } })
      .catch((e: Error) => { if (current) { setData(null); setError(e.message); } })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [allowed, query]);

  if (!allowed) return <ModulePlaceholder moduleKey="reports" href="/reports/channels" />;

  /** Everything chosen lives in the address, so a report can be bookmarked or sent to a colleague. */
  function go(changes: Record<string, string>) {
    const next = new URLSearchParams(search.toString());
    for (const [name, v] of Object.entries(changes)) if (v) next.set(name, v); else next.delete(name);
    router.push(next.size ? `/reports/channels?${next}` : "/reports/channels", { scroll: false });
  }

  function pickPeriod(period: string) {
    // Custom dates start from the ones on the screen.
    if (period === "custom") { if (data) go({ period: "", from: data.from, to: data.to }); }
    else go({ period: period === "30d" ? "" : period, from: "", to: "" });
  }

  const money = (amount: string) => formatPrice(amount, data?.currency ?? me.currency);
  const nothing = data && !data.totals.orders && !Number(data.totals.refunds) && !data.totals.customers;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Sales channels"
        description={data
          ? `${day(data.from)} to ${day(data.to)}, compared with ${day(data.compareFrom)} to ${day(data.compareTo)}, in the store's time zone (${data.timezone})`
          : "Every sales channel side by side"}
        actions={data && !loading && <Button variant="secondary" asChild><a href={`/api/reports/channels/export?${query}`} download>Export channels</a></Button>}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Period" className="w-40" value={custom ? "custom" : value("period") || "30d"} onChange={(e) => pickPeriod(e.target.value)}>
          {Object.entries(PERIODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          <option value="custom" disabled={!data && !custom}>Custom dates</option>
        </Select>
        {custom && (
          <form
            // Starts over when the address changes, for example with Back.
            key={`${value("from")} ${value("to")}`}
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              go({ from: String(form.get("from")), to: String(form.get("to")) });
            }}
          >
            <Input type="date" name="from" aria-label="First day" required defaultValue={value("from")} className="w-38" />
            <span className="text-sm text-muted">to</span>
            <Input type="date" name="to" aria-label="Last day" required defaultValue={value("to")} className="w-38" />
            <Button type="submit" variant="secondary">Apply</Button>
          </form>
        )}
      </div>

      {error && <Alert tone="error">The report couldn&apos;t load: {error}</Alert>}
      {data && data.otherCurrencyOrders > 0 && (
        <Alert tone="warning">
          {count(data.otherCurrencyOrders)} {data.otherCurrencyOrders === 1 ? "order" : "orders"} paid in another currency {data.otherCurrencyOrders === 1 ? "is" : "are"} left out of these numbers.
        </Alert>
      )}

      {!data ? !error && (
        <div role="status" aria-label="Loading the report" className="flex flex-col gap-4">
          <Skeleton className="h-16" />
          <Skeleton className="h-40" />
          <Skeleton className="h-64" />
        </div>
      ) : nothing ? (
        <section className="card">
          <EmptyState title="No sales in this period">Sales show up here once orders are marked as paid. Try a longer period.</EmptyState>
        </section>
      ) : (
        <div className={cn("flex flex-col gap-4 transition-opacity", loading && "opacity-50")} aria-busy={loading}>
          <section className="card p-2" aria-label="Totals for the period">
            <dl className="flex flex-wrap gap-1">
              <Figure label="Net sales" hint="Paid orders less refunds" value={money(data.totals.net)} trend={change(Number(data.totals.net), Number(data.totals.before.net))} />
              <Figure label="Paid orders" hint="Orders marked as paid in the period" value={count(data.totals.orders)} trend={change(data.totals.orders, data.totals.before.orders)} />
              <Figure label="Customers" hint="Customers who placed an order, without guests and cancelled orders. Someone who bought through two channels counts once." value={count(data.totals.customers)} trend={change(data.totals.customers, data.totals.before.customers)} />
              <Figure label="New customers" hint="Customers whose first order ever was placed in the period" value={count(data.totals.newCustomers)} />
            </dl>
          </section>
          <ShareCard data={data} money={money} />
          <ChannelTable data={data} money={money} />
        </div>
      )}
    </div>
  );
}

function Trend({ value }: { value: number | null }) {
  if (value === null) return null;
  return (
    <span className={cn("text-xs font-medium", value < 0 ? "text-danger" : "text-success")} title="Compared with as many days just before">
      {value < 0 ? "↘" : value > 0 ? "↗" : "→"} {Math.abs(value)}%
    </span>
  );
}

function Figure({ label, hint, value, trend }: { label: string; hint: string; value: string; trend?: number | null }) {
  return (
    <div className="min-w-0 flex-1 basis-40 rounded-control px-3 py-2.5">
      <dt className="text-xs font-medium text-muted"><span title={hint} className="underline decoration-line-strong decoration-dotted underline-offset-4">{label}</span><span className="sr-only">. {hint}</span></dt>
      <dd className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-lg font-bold">{value}</span>
        {trend !== undefined && <Trend value={trend} />}
      </dd>
    </div>
  );
}

/** Each channel's part of total sales as one bar, with a legend that names every channel and its figures. */
function ShareCard({ data, money }: { data: Report; money: (amount: string) => string }) {
  const selling = data.channels.filter((c) => c.share > 0);
  return (
    <section className="card p-4" aria-labelledby="share-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="share-heading" className="text-section">Share of total sales</h2>
        <p className="text-note text-muted">Before refunds, so a channel with refunds only doesn&apos;t go below zero.</p>
      </div>
      {!selling.length ? (
        <p className="py-6 text-center text-sm text-muted">No orders were paid in this period, only refunds.</p>
      ) : (
        <div className="mt-3 flex h-6 gap-0.5" role="img" aria-label={`Share of total sales: ${data.channels.map((c) => `${CHANNELS[c.channel]} ${c.share}%`).join(", ")}`}>
          {selling.map((c, i) => (
            <div
              key={c.channel}
              title={`${CHANNELS[c.channel]}: ${money(c.total)}, ${c.share}%`}
              className={cn("min-w-1", i === 0 && "rounded-l-sm", i === selling.length - 1 && "rounded-r-sm")}
              style={{ flexGrow: c.share, flexBasis: 0, background: COLORS[c.channel] }}
            />
          ))}
        </div>
      )}
      <ul className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {data.channels.map((c) => (
          <li key={c.channel} className={cn("flex items-baseline gap-2", !c.share && "text-muted")}>
            <span className="size-2.5 shrink-0 translate-y-px rounded-sm" style={{ background: COLORS[c.channel] }} aria-hidden />
            <span className="font-medium">{CHANNELS[c.channel]}</span>
            <span className="ml-auto tabular-nums">{money(c.total)}</span>
            <span className="w-12 text-right text-note text-muted tabular-nums">{c.share}%</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One row per channel, the totals on top. A channel's name opens its sales report for the same days. */
function ChannelTable({ data, money }: { data: Report; money: (amount: string) => string }) {
  const search = useSearchParams();
  const minus = (amount: string) => (Number(amount) ? `−${money(amount)}` : money(amount));
  const salesReport = (channel: Channel) => {
    const q = new URLSearchParams(FILTERS.flatMap((name) => (search.get(name) ? [[name, search.get(name)!]] : [])));
    q.set("channel", channel);
    return `/reports?${q}`;
  };
  const row = (f: Figures, before: Before) => (
    <>
      <td className={cn(cell, "text-right")}>{count(f.orders)}</td>
      <td className={cn(cell, "text-right")}>{count(f.units)}</td>
      <td className={cn(cell, "text-right")}>{money(f.total)}</td>
      <td className={cn(cell, "text-right")}>{minus(f.refunds)}</td>
      <td className={cn(cell, "text-right font-semibold")}>{money(f.net)}</td>
      <td className={cn(cell, "text-right")}>{money(f.averageOrder)}</td>
      <td className={cn(cell, "text-right")}>{count(f.customers)}</td>
      <td className={cn(cell, "text-right")}>{count(f.newCustomers)}</td>
      <td className={cn(cell, "text-right font-normal text-muted")}>
        <span className="mr-2">{money(before.net)}</span>
        <Trend value={change(Number(f.net), Number(before.net))} />
      </td>
    </>
  );
  return (
    <section className="card overflow-hidden" aria-labelledby="channels-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line-soft px-4 py-3">
        <h2 id="channels-heading" className="text-section">By channel</h2>
        <p className="text-note text-muted">Sales count on the day an order was paid, refunds on the day they were made. Tax is included.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="border-b border-line-soft bg-sunken">
            <tr>
              <th scope="col" className={cn(head, "text-left")}>Channel</th>
              {["Paid orders", "Units sold", "Total sales", "Refunds", "Net sales", "Avg. order", "Customers", "New", "Net the days before"].map((label) => <th key={label} scope="col" className={cn(head, "text-right")}>{label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            <tr className="font-semibold">
              <th scope="row" className={cn(cell, "text-left font-semibold")}>All channels</th>
              {row(data.totals, data.totals.before)}
            </tr>
            {data.channels.map((c) => (
              <tr key={c.channel} className={cn("hover:bg-sunken", !c.orders && !Number(c.refunds) && !c.customers && "text-muted")}>
                <th scope="row" className={cn(cell, "text-left font-normal")}>
                  <span className="flex items-center gap-2">
                    <span className="size-2.5 shrink-0 rounded-sm" style={{ background: COLORS[c.channel] }} aria-hidden />
                    <Link href={salesReport(c.channel)} className="hover:underline" title={`Sales report for ${CHANNELS[c.channel]}, same days`}>{CHANNELS[c.channel]}</Link>
                  </span>
                </th>
                {row(c, c.before)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line-soft px-4 py-3 text-note text-muted">
        Customers placed an order in the period, without guests and cancelled orders; someone who bought through two channels counts in both, and once in all channels.
        New: their first order ever was placed through that channel in the period.
      </p>
    </section>
  );
}
