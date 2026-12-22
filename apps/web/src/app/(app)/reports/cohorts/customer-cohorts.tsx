"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Select } from "@/components/ui/form";
import { EmptyState, PageHeader, Segmented, Skeleton } from "@/components/ui/page";
import { SummaryStrip } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { CHANNELS, type Channel } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { cn } from "@/lib/utils";

/** Amounts are texts in the store's currency, exact to the cent. */
interface Cohorts {
  from: string;
  to: string;
  currency: string;
  timezone: string;
  totals: { customers: number; repeatCustomers: number; repeatRate: number; orders: number; net: string; spentPerCustomer: string };
  /** Oldest first. Each list has one entry per month from the cohort's month to this month. */
  cohorts: { month: string; customers: number; active: number[]; orders: number[]; net: string[]; spent: string[] }[];
  /** Per month since the first order, across the cohorts old enough to have it. Null when none with customers is. */
  average: { customers: number; active: number; retention: number | null; spent: string | null }[];
}

const PERIODS = { "12m": "Last 12 months", "6m": "Last 6 months", "24m": "Last 24 months" };
const SHOW = [{ value: "retention", label: "Percent" }, { value: "customers", label: "Customers" }, { value: "spent", label: "Spent per customer" }] as const;
type Show = (typeof SHOW)[number]["value"];
const FILTERS = ["period", "channel"];

/**
 * One blue, light to dark, for how high a cell is compared with the highest in the table. Steps of the validated sequential ramp;
 * from the 7th on the text turns white to stay readable.
 */
const RAMP = ["#cce3fd", "#b6d5f8", "#9dc8f7", "#84b9f3", "#6aabf1", "#519ced", "#338ced", "#257de0", "#2370cd", "#1b64be"];
const DARK_FROM = 6;

const monthName = (month: string) => new Date(`${month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
/** The month `later` months after `month`, both YYYY-MM. */
const addMonths = (month: string, later: number) => {
  const m = Number(month.slice(5, 7)) - 1 + later;
  return `${Number(month.slice(0, 4)) + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`;
};
const count = (value: number) => value.toLocaleString("en");
const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

const head = "h-10 whitespace-nowrap px-2 text-xs font-medium text-muted first:pl-4 last:pr-4";

export function CustomerCohorts() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "reports");
  const router = useRouter();
  const search = useSearchParams();
  const value = (name: string) => search.get(name) ?? "";
  const query = new URLSearchParams(FILTERS.flatMap((name) => (value(name) ? [[name, value(name)]] : []))).toString();
  const show: Show = SHOW.some((s) => s.value === value("show")) ? (value("show") as Show) : "retention";

  const [data, setData] = useState<Cohorts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    // A slow answer to an earlier choice must not replace a newer one.
    let current = true;
    setLoading(true);
    api<Cohorts>(`/reports/cohorts?${query}`)
      .then((report) => { if (current) { setData(report); setError(null); } })
      .catch((e: Error) => { if (current) { setData(null); setError(e.message); } })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [allowed, query]);

  if (!allowed) return <ModulePlaceholder moduleKey="reports" href="/reports/cohorts" />;

  /** Everything chosen lives in the address, so a view can be bookmarked or sent to a colleague. */
  function go(changes: Record<string, string>) {
    const next = new URLSearchParams(search.toString());
    for (const [name, v] of Object.entries(changes)) if (v) next.set(name, v); else next.delete(name);
    router.push(next.size ? `/reports/cohorts?${next}` : "/reports/cohorts", { scroll: false });
  }

  const money = (amount: string) => formatPrice(amount, data?.currency ?? me.currency);
  const exportQuery = new URLSearchParams(query);
  exportQuery.set("show", show);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Customer cohorts"
        description={data
          ? `Customers grouped by the month of their first order, ${monthName(data.from.slice(0, 7))} to ${monthName(data.to.slice(0, 7))}, in the store's time zone (${data.timezone})`
          : "Customers grouped by the month of their first order, and how many came back"}
        actions={data && !loading && <Button variant="secondary" asChild><a href={`/api/reports/cohorts/export?${exportQuery}`} download>Export table</a></Button>}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Period" className="w-44" value={value("period") || "12m"} onChange={(e) => go({ period: e.target.value === "12m" ? "" : e.target.value })}>
          {Object.entries(PERIODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Select aria-label="Channel of the first order" className="w-64" value={value("channel")} onChange={(e) => go({ channel: e.target.value })}>
          <option value="">First order from any channel</option>
          {(Object.keys(CHANNELS) as Channel[]).map((c) => <option key={c} value={c}>First order from {CHANNELS[c]}</option>)}
        </Select>
        <div className="ml-auto">
          <Segmented label="Show in the table" options={SHOW} value={show} onChange={(v) => go({ show: v === "retention" ? "" : v })} />
        </div>
      </div>

      {error && <Alert tone="error">The cohorts couldn&apos;t load: {error}</Alert>}

      {!data ? !error && (
        <div role="status" aria-label="Loading the cohorts" className="flex flex-col gap-4">
          <Skeleton className="h-16" />
          <Skeleton className="h-96" />
        </div>
      ) : !data.totals.customers ? (
        <section className="card">
          <EmptyState title="No new customers in this period">
            A cohort starts with a customer&apos;s first order. Guests and cancelled orders don&apos;t count. Try a longer period{value("channel") && " or another channel"}.
          </EmptyState>
        </section>
      ) : (
        <div className={cn("flex flex-col gap-4 transition-opacity", loading && "opacity-50")} aria-busy={loading}>
          <SummaryStrip
            label="Totals for the period"
            items={[
              { label: "New customers", value: count(data.totals.customers) },
              { label: "Came back in a later month", value: <>{count(data.totals.repeatCustomers)} <span className="text-sm font-normal text-muted">({data.totals.repeatRate}%)</span></> },
              { label: "Orders, first ones included", value: count(data.totals.orders) },
              { label: "Spent per customer so far", value: money(data.totals.spentPerCustomer) },
            ]}
          />
          <CohortTable data={data} show={show} money={money} />
        </div>
      )}
    </div>
  );
}

/** A cell's shade: none for nothing, then the ramp step for its share of the highest value. */
function shade(value: number, max: number) {
  if (value <= 0 || max <= 0) return null;
  const step = Math.min(RAMP.length - 1, Math.max(0, Math.ceil((value / max) * RAMP.length) - 1));
  return { background: RAMP[step]!, dark: step >= DARK_FROM };
}

/** Oldest cohort first, one column per month since the first order, and the average of all cohorts at the bottom. */
function CohortTable({ data, show, money }: { data: Cohorts; show: Show; money: (amount: string) => string }) {
  const columns = data.average.length;
  const thisMonth = data.to.slice(0, 7);
  const number = (c: Cohorts["cohorts"][number], i: number) =>
    show === "retention" ? percent(c.active[i]!, c.customers) : show === "customers" ? c.active[i]! : Number(c.spent[i]);
  const text = (n: number, amount?: string) => (show === "retention" ? `${n}%` : show === "customers" ? count(n) : money(amount!));
  // Month 0 is the whole cohort, so it would make every later month look pale: it isn't shaded and doesn't set the scale.
  // What a customer spent only grows, so there every month counts.
  const withCustomers = data.cohorts.filter((c) => c.customers);
  const max = Math.max(0, ...withCustomers.flatMap((c) => c.active.map((_, i) => (show !== "spent" && i === 0 ? 0 : number(c, i)))));

  const caption = { retention: "Percent of each cohort who placed an order in that month", customers: "Customers of each cohort who placed an order in that month", spent: "What a customer of each cohort spent up to the end of that month, on average" }[show];
  const hint = (c: Cohorts["cohorts"][number], i: number) => {
    const month = monthName(addMonths(c.month, i));
    const partial = addMonths(c.month, i) === thisMonth ? " (to date)" : "";
    if (show === "spent") return `Customers from ${monthName(c.month)}, by the end of ${month}${partial}: ${money(c.spent[i]!)} per customer, ${c.customers} ${c.customers === 1 ? "customer" : "customers"}`;
    return `Customers from ${monthName(c.month)}, in ${month}${partial}: ${c.active[i]} of ${c.customers} placed an order (${percent(c.active[i]!, c.customers)}%), ${c.orders[i]} ${c.orders[i] === 1 ? "order" : "orders"}`;
  };

  return (
    <section className="card overflow-hidden" aria-labelledby="cohorts-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line-soft px-4 py-3">
        <h2 id="cohorts-heading" className="text-section">By month of first order</h2>
        <p className="text-note text-muted">{caption}. Point at a cell for details.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-0.5 text-sm tabular-nums">
          <caption className="sr-only">{caption}. Rows are the month of the first order, columns the months after it.</caption>
          <thead>
            <tr>
              <th scope="col" className={cn(head, "text-left")}>First order</th>
              <th scope="col" className={cn(head, "text-right")}>Customers</th>
              {Array.from({ length: columns }, (_, i) => (
                <th key={i} scope="col" className={cn(head, "min-w-14 text-center")} title={i === 0 ? "The month of the first order" : `${i} ${i === 1 ? "month" : "months"} after the first order`}>
                  Month {i}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.cohorts.map((c) => (
              <tr key={c.month} className={cn(!c.customers && "text-muted")}>
                <th scope="row" className="h-9 whitespace-nowrap pl-4 pr-2 text-left font-normal">{monthName(c.month)}</th>
                <td className="h-9 whitespace-nowrap px-2 text-right font-medium">{count(c.customers)}</td>
                {Array.from({ length: columns }, (_, i) => {
                  if (i >= c.active.length) return <td key={i} aria-hidden />;
                  if (!c.customers) return <td key={i} className="h-9 text-center text-muted">–</td>;
                  const n = number(c, i);
                  const fill = show !== "spent" && i === 0 ? null : shade(n, max);
                  return (
                    <td
                      key={i}
                      title={hint(c, i)}
                      className={cn("h-9 min-w-14 whitespace-nowrap rounded-sm px-2 text-center", !fill && "bg-sunken", fill?.dark && "font-medium text-white", !n && "text-muted")}
                      style={fill ? { background: fill.background } : undefined}
                    >
                      {text(n, c.spent[i])}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <th scope="row" className="h-10 whitespace-nowrap border-t border-line-soft pl-4 pr-2 text-left" title="Every cohort old enough to have that month, each counted by its size">All cohorts</th>
              <td className="h-10 whitespace-nowrap border-t border-line-soft px-2 text-right">{count(data.totals.customers)}</td>
              {data.average.map((a, i) => (
                <td
                  key={i}
                  className="h-10 whitespace-nowrap border-t border-line-soft px-2 text-center"
                  title={a.retention === null ? "No cohort with customers has reached this month yet" : `Across ${count(a.customers)} customers: ${count(a.active)} placed an order (${a.retention}%), ${money(a.spent!)} spent each so far`}
                >
                  {a.retention === null ? <span className="font-normal text-muted">–</span> : show === "retention" ? `${a.retention}%` : show === "customers" ? count(a.active) : money(a.spent!)}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="border-t border-line-soft px-4 py-3 text-note text-muted">
        A customer is in the cohort of their first order ever; guests and cancelled orders don&apos;t count. The last cell of each row is this month, so far.
        Money is paid orders less refunds, in the month the order was placed, in the store&apos;s currency.
      </p>
    </section>
  );
}
