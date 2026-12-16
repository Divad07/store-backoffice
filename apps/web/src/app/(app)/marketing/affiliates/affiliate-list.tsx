"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { DataTable, rowLink, type Column } from "@/components/ui/data-table";
import { useToast } from "@/components/ui/feedback";
import { Alert, Select } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { affiliateError, type AffiliateStats, type AffiliateSummary } from "@/lib/affiliates";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { canView } from "@/lib/permissions";
import { useList } from "@/lib/use-list";
import { formatDate } from "@/lib/utils";
import { Figure, MarketingHeading } from "../marketing-heading";
import { AffiliateDialog } from "./affiliate-dialog";

const FILTERS = ["q", "status"] as const;
const HIGH_FIRST = { first: "desc", asc: "lowest first", desc: "highest first" } as const;

const columns = (currency: string): Column<AffiliateSummary>[] => [
  {
    label: "Affiliate",
    main: true,
    sort: { by: "name", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (a) => (
      <>
        <Link href={`/marketing/affiliates/${a.id}`} className={rowLink}>{a.name}</Link>
        <span className="block truncate text-note text-muted">{a.email}</span>
      </>
    ),
  },
  { label: "Code", cell: (a) => <span className="flex items-center gap-2 font-medium">{a.code}{!a.active && <Badge>Paused</Badge>}</span> },
  { label: "Commission", className: "max-lg:hidden", align: "right", cell: (a) => <span className="text-ink-soft">{a.commissionRate}%</span> },
  { label: "Orders", className: "max-md:hidden", align: "right", sort: { by: "orders", ...HIGH_FIRST }, cell: (a) => a.orders.toLocaleString("en") },
  { label: "Revenue", className: "max-md:hidden", align: "right", sort: { by: "revenue", ...HIGH_FIRST }, cell: (a) => formatPrice(a.revenue, currency) },
  { label: "Pending", className: "max-lg:hidden", align: "right", cell: (a) => <span className="text-ink-soft">{formatPrice(a.pending, currency)}</span> },
  { label: "To pay", align: "right", className: "max-sm:hidden", sort: { by: "due", ...HIGH_FIRST }, cell: (a) => <span className={Number(a.due) > 0 ? "font-medium" : "text-ink-soft"}>{formatPrice(a.due, currency)}</span> },
  { label: "Added", className: "max-xl:hidden", align: "right", sort: { by: "newest", first: "desc", asc: "oldest first", desc: "newest first" }, cell: (a) => <time dateTime={a.createdAt} className="text-ink-soft">{formatDate(a.createdAt)}</time> },
];

export function AffiliateList() {
  const { me } = useSession();
  const router = useRouter();
  const toast = useToast();
  const allowed = canView(me.permissions, "marketing");
  const canEdit = me.permissions.marketing === "edit";
  const list = useList<AffiliateSummary>({ path: "/marketing/affiliates", endpoint: "/marketing/affiliates", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const [stats, setStats] = useState<AffiliateStats | null>(null);
  const [adding, setAdding] = useState(false);

  // The list works without the totals.
  useEffect(() => {
    if (allowed) api<AffiliateStats>("/marketing/affiliates/stats").then(setStats).catch(() => undefined);
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="marketing" />;
  const money = (v: string) => formatPrice(v, me.currency);

  return (
    <div className="space-y-5">
      <MarketingHeading current="/marketing/affiliates" actions={canEdit && <Button type="button" onClick={() => setAdding(true)}><Plus aria-hidden />New affiliate</Button>} />
      {error != null && <Alert tone="error">{affiliateError(error, "The affiliates couldn't load. Try again.")}</Alert>}
      {stats && (
        <dl className="grid grid-cols-2 rounded-panel border border-line bg-surface lg:grid-cols-4 lg:divide-x lg:divide-line">
          <Figure label="Revenue through affiliates" value={money(stats.revenue)} note={`${stats.orders.toLocaleString("en")} ${stats.orders === 1 ? "order" : "orders"}. Paid, after refunds`} />
          <Figure label="Commission to pay" value={money(stats.due)} note="Approved and not paid yet" />
          <Figure label="Commission pending" value={money(stats.pending)} note={`Until paid and ${stats.returnDays} days after delivery`} />
          <Figure label="Commission paid" value={money(stats.paid)} note="All payouts so far" />
        </dl>
      )}
      <DataTable
        list={list}
        columns={columns(me.currency)}
        defaultSort="revenue"
        noun="affiliate"
        searchLabel="Search by name, email or code"
        filters={
          <Select aria-label="Status" value={value("status")} onChange={(e) => go({ status: e.target.value })} className="w-auto min-w-[140px] max-sm:flex-1">
            <option value="">Active and paused</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
          </Select>
        }
        empty={
          <EmptyState title="No affiliates yet" action={canEdit && <Button type="button" variant="secondary" onClick={() => setAdding(true)}>Add the first affiliate</Button>}>
            Partners who recommend your store. They get their own code, and earn commission when staff enter it on an order.
          </EmptyState>
        }
      />
      {adding && <AffiliateDialog onClose={() => setAdding(false)} onSaved={(a) => { toast("Affiliate added."); router.push(`/marketing/affiliates/${a.id}`); }} />}
    </div>
  );
}
