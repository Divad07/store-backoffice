"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { DataTable, rowLink, type Column } from "@/components/ui/data-table";
import { Alert, Select } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { formatPrice } from "@/lib/catalog";
import { discountError, DISCOUNT_STATES, discountValue, type Discount } from "@/lib/discounts";
import { canView } from "@/lib/permissions";
import { useList } from "@/lib/use-list";
import { formatDate, formatDateTime } from "@/lib/utils";
import { MarketingHeading } from "../marketing-heading";

const FILTERS = ["q", "status"] as const;
const HIGH_FIRST = { first: "desc", asc: "lowest first", desc: "highest first" } as const;

const columns = (currency: string, canEdit: boolean): Column<Discount>[] => [
  {
    label: "Code",
    main: true,
    sort: { by: "code", first: "asc", asc: "A to Z", desc: "Z to A" },
    cell: (d) => (
      <>
        {canEdit ? <Link href={`/marketing/discounts/${d.id}`} className={rowLink}>{d.code}</Link> : <span className="block truncate font-semibold">{d.code}</span>}
        <span className="block truncate text-note text-muted">
          {discountValue(d, d.currency)} off{d.minSubtotal && `, from ${formatPrice(d.minSubtotal, d.currency)}`}
        </span>
      </>
    ),
  },
  { label: "Status", cell: (d) => <Badge dot tone={DISCOUNT_STATES[d.state].tone}>{DISCOUNT_STATES[d.state].label}</Badge> },
  { label: "Starts", className: "max-xl:hidden", cell: (d) => <span className="text-ink-soft">{formatDateTime(d.startsAt ?? d.createdAt)}</span> },
  { label: "Ends", className: "max-lg:hidden", sort: { by: "ends", first: "asc", asc: "soonest first", desc: "latest first" }, cell: (d) => <span className="text-ink-soft">{d.endsAt ? formatDateTime(d.endsAt) : "No end"}</span> },
  { label: "Used", className: "max-sm:hidden", align: "right", sort: { by: "used", ...HIGH_FIRST }, cell: (d) => <>{d.used.toLocaleString("en")}{d.usageLimit !== null && <span className="text-muted"> of {d.usageLimit.toLocaleString("en")}</span>}</> },
  { label: "Discount given", className: "max-md:hidden", align: "right", sort: { by: "given", ...HIGH_FIRST }, cell: (d) => formatPrice(d.given, currency) },
  { label: "Added", className: "max-xl:hidden", align: "right", sort: { by: "newest", first: "desc", asc: "oldest first", desc: "newest first" }, cell: (d) => <time dateTime={d.createdAt} className="text-ink-soft">{formatDate(d.createdAt)}</time> },
];

export function DiscountList() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "marketing");
  const canEdit = me.permissions.marketing === "edit";
  const list = useList<Discount>({ path: "/marketing/discounts", endpoint: "/marketing/discounts", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;

  if (!allowed) return <ModulePlaceholder moduleKey="marketing" />;

  return (
    <div className="flex flex-col gap-4">
      <MarketingHeading title="Discounts" actions={canEdit && <Button asChild><Link href="/marketing/discounts/new"><Plus aria-hidden />New discount</Link></Button>} />
      {error != null && <Alert tone="error">{discountError(error, "The discounts couldn't load. Try again.")}</Alert>}
      <DataTable
        list={list}
        columns={columns(me.currency, canEdit)}
        defaultSort="newest"
        noun="discount"
        searchLabel="Search by code"
        filters={
          <Select aria-label="Status" value={value("status")} onChange={(e) => go({ status: e.target.value })} className="w-auto min-w-[140px] max-sm:flex-1">
            <option value="">Any status</option>
            {Object.entries(DISCOUNT_STATES).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
          </Select>
        }
        empty={
          <EmptyState title="No discounts yet" action={canEdit && <Button asChild variant="secondary"><Link href="/marketing/discounts/new">Add the first discount</Link></Button>}>
            Codes for a percentage or an amount off. Customers mention them, and staff enter them when they take the order.
          </EmptyState>
        }
      />
    </div>
  );
}
