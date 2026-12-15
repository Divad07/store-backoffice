"use client";

import { ArrowDownRight, ArrowUpRight, PackageOpen } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SalesChart } from "@/components/sales-chart";
import { useSession } from "@/components/session-provider";
import { Alert } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import type { OrderSummary } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { formatMoney, timeAgo } from "@/lib/utils";
import { FulfilmentBadge, PaymentBadge } from "./orders/order-badges";

interface Summary {
  currency: string;
  /** Oldest day first, the last is today. Null for roles that see neither orders nor reports. */
  salesByDay: { date: string; revenue: number; orders: number; paidOrders: number }[] | null;
  recentOrders: OrderSummary[];
  lowStockCount: number;
  lowStock: { sku: string; productId: string; product: string; stock: number }[];
  openTicketCount: number;
  openTickets: { id: string; subject: string; customer: string; age: string }[];
}

export default function DashboardPage() {
  const { me } = useSession();
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Summary>("/dashboard/summary").then(setData).catch((e: Error) => setError(e.message));
  }, []);

  const firstName = me.user.name.split(" ")[0];
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  if (error) return <Alert tone="error">The dashboard couldn&apos;t load: {error}</Alert>;
  if (!data) return <DashboardSkeleton />;

  const { currency, salesByDay: sales } = data;
  const seesTickets = canView(me.permissions, "support");
  const now = sales?.at(-1);
  const before = sales?.at(-2);
  // Nothing sold yesterday means there is no percentage to show.
  const change = now && before && before.revenue > 0 ? (now.revenue - before.revenue) / before.revenue : null;
  const up = (change ?? 0) >= 0;
  const paidOrders = sales?.reduce((sum, d) => sum + d.paidOrders, 0) ?? 0;
  const revenue = sales?.reduce((sum, d) => sum + d.revenue, 0) ?? 0;

  return (
    <div className="mx-auto max-w-[1180px] space-y-8">
      {seesTickets && <Alert tone="info">Support tickets are sample data until Support is built. Orders, revenue and stock are real.</Alert>}

      {/* The day at a glance, written as a sentence rather than a row of tiles. */}
      <section aria-labelledby="today">
        <p className="text-sm text-muted">{today}</p>
        <h1 id="today" className="mt-2 max-w-[26ch] text-[clamp(28px,4vw,44px)] font-semibold leading-[1.08] tracking-[-0.025em] text-ink">
          Good {greeting()}, {firstName}.{now && ` ${now.orders} ${now.orders === 1 ? "order" : "orders"} and ${formatMoney(now.revenue, currency)} so far today.`}
        </h1>
        <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-4 border-t border-line pt-5 text-sm">
          {sales && (
            <>
              <Stat label="Against yesterday">
                {change === null ? "No sales yesterday" : (
                  <span className={`inline-flex items-center gap-1 font-semibold ${up ? "text-shelf" : "text-danger"}`}>
                    {up ? <ArrowUpRight className="size-4" aria-hidden /> : <ArrowDownRight className="size-4" aria-hidden />}
                    {up ? "+" : ""}{(change * 100).toFixed(1)}% revenue
                  </span>
                )}
              </Stat>
              <Stat label="Average order, 14 days">{paidOrders ? formatPrice(String(revenue / paidOrders), currency) : "—"}</Stat>
            </>
          )}
          {seesTickets && <Stat label="Open support tickets (sample)">{data.openTicketCount}</Stat>}
          {canView(me.permissions, "catalog") && (
            <Stat label="Variants low on stock">
              <span className={data.lowStockCount ? "font-semibold text-amber" : undefined}>{data.lowStockCount}</span>
            </Stat>
          )}
        </dl>
      </section>

      {sales && (
        <Panel>
          <PanelHeader title="Revenue, last 14 days" description="Orders by the day they were paid, before refunds." />
          <div className="px-3 pb-3 pt-2 sm:px-5">
            <SalesChart data={sales} currency={currency} />
          </div>
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {canView(me.permissions, "orders") && (
          <Panel className="min-w-0">
            <PanelHeader title="Latest orders" action={<Link href="/orders" className="text-sm font-semibold text-shelf hover:underline">All orders</Link>} />
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="text-left text-[13px] text-muted">
                    <th className="px-5 py-2.5 font-medium">Order</th>
                    <th className="px-3 py-2.5 font-medium">Customer</th>
                    <th className="px-3 py-2.5 font-medium">Payment</th>
                    <th className="px-3 py-2.5 font-medium">Delivery</th>
                    <th className="px-5 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentOrders.length === 0 && <tr><td colSpan={5} className="border-t border-line-soft px-5 py-4 text-muted">No orders yet.</td></tr>}
                  {data.recentOrders.map((o) => (
                    <tr key={o.id} className="relative border-t border-line-soft hover:bg-canvas/60">
                      <td className="px-5 py-3">
                        {/* The link covers the whole row. */}
                        <Link href={`/orders/${o.id}`} className="font-semibold after:absolute after:inset-0">#{o.number}</Link>
                        <span className="block text-[12px] text-faint">{timeAgo(o.createdAt)}</span>
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-3">{o.customerName}</td>
                      <td className="px-3 py-3"><PaymentBadge value={o.payment} /></td>
                      <td className="px-3 py-3"><FulfilmentBadge value={o.fulfilment} /></td>
                      <td className="px-5 py-3 text-right font-semibold">{formatPrice(o.total, o.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}

        <div className="space-y-6">
          {canView(me.permissions, "catalog") && (
            <Panel>
              <PanelHeader title="Running low" description="Live variants with 5 or fewer in stock." action={<Link href="/catalog?stock=low" className="text-sm font-semibold text-shelf hover:underline">Catalog</Link>} />
              {data.lowStock.length === 0 && <p className="px-5 py-4 text-sm text-muted">Nothing is running low.</p>}
              <ul>
                {data.lowStock.map((s) => (
                  <li key={s.sku} className="flex items-center gap-3 border-t border-line-soft px-5 py-2.5 first:border-t-0 text-sm">
                    <PackageOpen className="size-4 shrink-0 text-faint" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <Link href={`/catalog/${s.productId}`} className="block truncate hover:underline">{s.product}</Link>
                      <span className="block text-[12px] text-faint">{s.sku}</span>
                    </span>
                    <span className={`font-semibold ${s.stock <= 2 ? "text-amber" : "text-ink-soft"}`}>{s.stock} left</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          {canView(me.permissions, "support") && (
            <Panel>
              <PanelHeader title="Waiting for a reply" description="Sample data until Support is built." />
              <ul>
                {data.openTickets.map((t) => (
                  <li key={t.id} className="border-t border-line-soft px-5 py-3 first:border-t-0 text-sm">
                    <p className="font-medium">{t.subject}</p>
                    <p className="text-[13px] text-muted">{t.customer}, waiting {t.age}</p>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-0.5 text-[15px] font-semibold text-ink">{children}</dd>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
}

function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-[1180px] animate-pulse space-y-8" aria-busy="true" aria-label="Loading dashboard">
      <div className="h-4 w-40 rounded bg-line-soft" />
      <div className="h-24 max-w-2xl rounded bg-line-soft" />
      <div className="h-72 rounded-[var(--radius-panel)] bg-line-soft" />
    </div>
  );
}
