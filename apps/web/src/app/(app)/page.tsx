"use client";

import { ArrowDownRight, ArrowUpRight, PackageOpen } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SalesChart } from "@/components/sales-chart";
import { useSession } from "@/components/session-provider";
import { Alert } from "@/components/ui/form";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { canView } from "@/lib/permissions";
import { formatMoney, timeAgo } from "@/lib/utils";

interface Summary {
  sample: boolean;
  currency: string;
  kpis: { ordersToday: number; ordersYesterday: number; revenueToday: number; revenueYesterday: number; averageOrderValue: number; openTickets: number; lowStockCount: number };
  salesByDay: { date: string; revenue: number; orders: number }[];
  recentOrders: { number: string; customer: string; total: number; status: string; fulfilment: string; placedAt: string }[];
  lowStock: { sku: string; productId: string; product: string; stock: number }[];
  openTickets: { id: string; subject: string; customer: string; age: string }[];
}

const statusTone: Record<string, "good" | "warn" | "bad" | "neutral"> = { Paid: "good", Pending: "warn", Refunded: "bad" };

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

  const { kpis, currency } = data;
  const revenueChange = kpis.revenueYesterday ? (kpis.revenueToday - kpis.revenueYesterday) / kpis.revenueYesterday : 0;
  const up = revenueChange >= 0;

  return (
    <div className="mx-auto max-w-[1180px] space-y-8">
      {data.sample && (
        <Alert tone="info">
          Orders, revenue and support tickets are sample numbers until those modules are built. Stock is real, from your catalog.
        </Alert>
      )}

      {/* The day at a glance, written as a sentence rather than a row of tiles. */}
      <section aria-labelledby="today">
        <p className="text-sm text-muted">{today}</p>
        <h1 id="today" className="mt-2 max-w-[26ch] text-[clamp(28px,4vw,44px)] font-semibold leading-[1.08] tracking-[-0.025em] text-ink">
          Good {greeting()}, {firstName}. {kpis.ordersToday} orders and {formatMoney(kpis.revenueToday, currency)} so far today.
        </h1>
        <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-4 border-t border-line pt-5 text-sm">
          <Stat label="Against yesterday">
            <span className={`inline-flex items-center gap-1 font-semibold ${up ? "text-shelf" : "text-danger"}`}>
              {up ? <ArrowUpRight className="size-4" aria-hidden /> : <ArrowDownRight className="size-4" aria-hidden />}
              {up ? "+" : ""}{(revenueChange * 100).toFixed(1)}% revenue
            </span>
          </Stat>
          <Stat label="Average order">{formatMoney(kpis.averageOrderValue, currency)}</Stat>
          <Stat label="Open support tickets">{kpis.openTickets}</Stat>
          {canView(me.permissions, "catalog") && (
            <Stat label="Variants low on stock">
              <span className={kpis.lowStockCount ? "font-semibold text-amber" : undefined}>{kpis.lowStockCount}</span>
            </Stat>
          )}
        </dl>
      </section>

      <Panel>
        <PanelHeader title="Revenue, last 14 days" description="Paid orders, before refunds." />
        <div className="px-3 pb-3 pt-2 sm:px-5">
          <SalesChart data={data.salesByDay} currency={currency} />
        </div>
      </Panel>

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
                    <th className="px-3 py-2.5 font-medium">Fulfilment</th>
                    <th className="px-5 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentOrders.map((o) => (
                    <tr key={o.number} className="border-t border-line-soft">
                      <td className="px-5 py-3">
                        <span className="font-semibold">{o.number}</span>
                        <span className="block text-[12px] text-faint">{timeAgo(o.placedAt)}</span>
                      </td>
                      <td className="px-3 py-3">{o.customer}</td>
                      <td className="px-3 py-3"><Badge tone={statusTone[o.status] ?? "neutral"}>{o.status}</Badge></td>
                      <td className="px-3 py-3 text-ink-soft">{o.fulfilment}</td>
                      <td className="px-5 py-3 text-right font-semibold">{formatMoney(o.total, currency)}</td>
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
              <PanelHeader title="Waiting for a reply" />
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
