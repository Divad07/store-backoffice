"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { SalesChart } from "@/components/sales-chart";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Input, Select } from "@/components/ui/form";
import { EmptyState, PageHeader, Segmented, Skeleton } from "@/components/ui/page";
import { SummaryStrip } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { CHANNELS, type Channel } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { cn } from "@/lib/utils";

/** Amounts are texts in the store's currency, exact to the cent. */
interface Amounts { orders: number; products: string; discounts: string; shipping: string; total: string; refunds: string; net: string }
interface Report {
  from: string;
  to: string;
  currency: string;
  timezone: string;
  totals: Amounts;
  /** Oldest first, also days without sales. */
  days: (Amounts & { date: string })[];
  /** Highest sales first, at most 100. `productCount` is how many there are. */
  products: { id: string; title: string; optionValues: string[]; sku: string; orders: number; quantity: number; sales: string }[];
  productCount: number;
  otherCurrencyOrders: number;
}

const PERIODS = { "7d": "Last 7 days", "30d": "Last 30 days", month: "This month", last_month: "Last month" };
const VIEWS = [{ value: "day", label: "By day" }, { value: "product", label: "By product" }] as const;
/** What the API needs to know; `by` only picks the table. */
const FILTERS = ["period", "from", "to", "channel"];

const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const count = (value: number) => value.toLocaleString("en");

const head = "h-10 whitespace-nowrap px-3 text-xs font-medium text-muted first:pl-4 last:pr-4";
const cell = "h-10 whitespace-nowrap px-3 first:pl-4 last:pr-4";

export function SalesReport() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "reports");
  const router = useRouter();
  const search = useSearchParams();
  const value = (name: string) => search.get(name) ?? "";
  const by = value("by") === "product" ? "product" : "day";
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
    api<Report>(`/reports/sales?${query}`)
      .then((report) => { if (current) { setData(report); setError(null); } })
      // Old numbers under a new period would be wrong, so they go.
      .catch((e: Error) => { if (current) { setData(null); setError(e.message); } })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [allowed, query]);

  if (!allowed) return <ModulePlaceholder moduleKey="reports" />;

  /** Everything chosen lives in the address, so a report can be bookmarked or sent to a colleague. */
  function go(changes: Record<string, string>) {
    const next = new URLSearchParams(search.toString());
    for (const [name, v] of Object.entries(changes)) if (v) next.set(name, v); else next.delete(name);
    router.push(next.size ? `/reports?${next}` : "/reports", { scroll: false });
  }

  function pickPeriod(period: string) {
    // Custom dates start from the ones on the screen.
    if (period === "custom") { if (data) go({ period: "", from: data.from, to: data.to }); }
    else go({ period: period === "30d" ? "" : period, from: "", to: "" });
  }

  const money = (amount: string) => formatPrice(amount, data?.currency ?? me.currency);
  /** Amounts that lower the total. */
  const minus = (amount: string) => (Number(amount) ? `−${money(amount)}` : money(amount));
  const exportQuery = new URLSearchParams(query);
  exportQuery.set("by", by);
  const nothing = data && !data.totals.orders && !Number(data.totals.refunds);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Sales reports"
        description={data ? `${day(data.from)} to ${day(data.to)}, in the store's time zone (${data.timezone})` : "Sales by day and by product"}
        actions={data && !loading && <Button variant="secondary" asChild><a href={`/api/reports/sales/export?${exportQuery}`} download>Export {by === "day" ? "days" : "products"}</a></Button>}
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
        <Select aria-label="Sales channel" className="w-40" value={value("channel")} onChange={(e) => go({ channel: e.target.value })}>
          <option value="">All channels</option>
          {(Object.keys(CHANNELS) as Channel[]).map((c) => <option key={c} value={c}>{CHANNELS[c]}</option>)}
        </Select>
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
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      ) : (
        <div className={cn("flex flex-col gap-4 transition-opacity", loading && "opacity-50")} aria-busy={loading}>
          <SummaryStrip
            label="Totals for the period"
            items={[
              { label: "Total sales", value: money(data.totals.total) },
              { label: "Refunds", value: minus(data.totals.refunds) },
              { label: "Net sales", value: money(data.totals.net) },
              { label: "Paid orders", value: count(data.totals.orders) },
            ]}
          />

          {nothing ? (
            <section className="card">
              <EmptyState title="No sales in this period">Orders show up here once they are marked as paid. Try other dates{value("channel") && " or another channel"}.</EmptyState>
            </section>
          ) : (
            <>
              <section className="card p-4" aria-labelledby="per-day">
                <h2 id="per-day" className="mb-3 text-section">Total sales per day</h2>
                <SalesChart data={data.days.map((d) => ({ date: d.date, value: Number(d.total) }))} label="Total sales" format={(v) => money(String(v))} table={false} />
              </section>

              <section className="card overflow-hidden" aria-label={by === "day" ? "Sales by day" : "Sales by product"}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line-soft px-2 py-2">
                  <Segmented label="Show sales" options={VIEWS} value={by} onChange={(v) => go({ by: v === "day" ? "" : v })} />
                  <p className="px-2 text-note text-muted">
                    {by === "day"
                      ? "Sales count on the day an order was paid, refunds on the day they were made. Tax is included."
                      : "Price times quantity, before order discounts, shipping and refunds."}
                  </p>
                </div>
                <div className="overflow-x-auto">
                  {by === "day" ? <DayTable data={data} money={money} minus={minus} /> : <ProductTable data={data} money={money} />}
                </div>
                {by === "product" && data.productCount > data.products.length && (
                  <p className="border-t border-line-soft px-4 py-3 text-note text-muted">The {data.products.length} best sellers of {count(data.productCount)}. The export has all of them.</p>
                )}
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Newest day first, with the totals on top so they are in view on a long period. */
function DayTable({ data, money, minus }: { data: Report; money: (amount: string) => string; minus: (amount: string) => string }) {
  const amounts = (row: Amounts) => (
    <>
      <td className={cn(cell, "text-right")}>{count(row.orders)}</td>
      <td className={cn(cell, "text-right")}>{money(row.products)}</td>
      <td className={cn(cell, "text-right")}>{minus(row.discounts)}</td>
      <td className={cn(cell, "text-right")}>{money(row.shipping)}</td>
      <td className={cn(cell, "text-right")}>{money(row.total)}</td>
      <td className={cn(cell, "text-right")}>{minus(row.refunds)}</td>
      <td className={cn(cell, "text-right font-semibold")}>{money(row.net)}</td>
    </>
  );
  return (
    <table className="w-full text-sm">
      <thead className="border-b border-line-soft bg-sunken">
        <tr>
          <th scope="col" className={cn(head, "text-left")}>Day</th>
          {["Orders", "Products", "Discounts", "Shipping", "Total sales", "Refunds", "Net sales"].map((label) => <th key={label} scope="col" className={cn(head, "text-right")}>{label}</th>)}
        </tr>
      </thead>
      <tbody className="divide-y divide-line-soft">
        <tr className="font-semibold"><th scope="row" className={cn(cell, "text-left font-semibold")}>Total</th>{amounts(data.totals)}</tr>
        {[...data.days].reverse().map((d) => (
          <tr key={d.date} className={cn("hover:bg-sunken", !d.orders && !Number(d.refunds) && "text-muted")}>
            <th scope="row" className={cn(cell, "text-left font-normal")}>{day(d.date)}</th>
            {amounts(d)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ProductTable({ data, money }: { data: Report; money: (amount: string) => string }) {
  if (!data.products.length) return <p className="px-4 py-14 text-center text-sm text-muted">No products were sold in this period.</p>;
  return (
    <table className="w-full text-sm">
      <thead className="border-b border-line-soft bg-sunken">
        <tr>
          <th scope="col" className={cn(head, "text-left")}>Product</th>
          <th scope="col" className={cn(head, "text-left")}>SKU</th>
          {["Orders", "Units sold", "Product sales"].map((label) => <th key={label} scope="col" className={cn(head, "text-right")}>{label}</th>)}
        </tr>
      </thead>
      <tbody className="divide-y divide-line-soft">
        {data.products.map((p) => (
          <tr key={p.id} className="hover:bg-sunken">
            <th scope="row" className={cn(cell, "w-full min-w-48 whitespace-normal py-1.5 text-left font-normal")}>
              <span className="font-semibold">{p.title}</span>
              {p.optionValues.length > 0 && <span className="text-muted"> {p.optionValues.join(" / ")}</span>}
            </th>
            <td className={cn(cell, "text-muted")}>{p.sku}</td>
            <td className={cn(cell, "text-right")}>{count(p.orders)}</td>
            <td className={cn(cell, "text-right")}>{count(p.quantity)}</td>
            <td className={cn(cell, "text-right font-medium")}>{money(p.sales)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
