"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { DataTable, rowLink, type Column } from "@/components/ui/data-table";
import { Alert, Select } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/page";
import { api } from "@/lib/api";
import { emailError, STATUSES, type LoggedEmail, type TemplateSummary } from "@/lib/emails";
import { canView } from "@/lib/permissions";
import { useList } from "@/lib/use-list";
import { formatDateTime } from "@/lib/utils";
import { EmailBadge, EmailTabs, MarketingHeading } from "../marketing-heading";

const FILTERS = ["q", "kind", "status", "campaign"] as const;

const COLUMNS: Column<LoggedEmail>[] = [
  {
    label: "To",
    main: true,
    cell: (e) => (
      <>
        <Link href={`/marketing/emails/${e.id}`} className={rowLink}>{e.toEmail ?? (e.affiliateId ? "Deleted affiliate" : "Deleted customer")}</Link>
        <span className="block truncate text-note text-muted">{e.subject || e.name}</span>
        <span className="block truncate text-note text-muted md:hidden">{formatDateTime(e.createdAt)}</span>
      </>
    ),
  },
  { label: "Email", className: "max-lg:hidden", cell: (e) => <span className="text-ink-soft">{e.name}{e.resent && " (sent again)"}</span> },
  { label: "Order", className: "max-lg:hidden", cell: (e) => <span className="text-ink-soft">{e.orderNumber ? `#${e.orderNumber}` : "–"}</span> },
  {
    label: "Created",
    className: "max-md:hidden",
    sort: { by: "created", first: "desc", asc: "oldest first", desc: "newest first" },
    cell: (e) => <span className="text-ink-soft">{formatDateTime(e.createdAt)}</span>,
  },
  { label: "Status", cell: (e) => <EmailBadge value={e.status} /> },
];

export function EmailList() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "marketing");
  const seesOrders = canView(me.permissions, "orders");
  const seesCustomers = canView(me.permissions, "customers");
  const list = useList<LoggedEmail>({ path: "/marketing/emails", endpoint: "/marketing/emails", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);

  // Only for the filter: without them the log still works.
  useEffect(() => {
    if (allowed) api<TemplateSummary[]>("/marketing/templates").then((all) => setTemplates(all.filter((t) => t.trigger !== "layout"))).catch(() => {});
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="marketing" />;

  return (
    <div className="flex flex-col gap-4">
      <MarketingHeading title="Emails" />
      {!seesOrders && <Alert>Your role can&apos;t see orders, so the addresses and contents of emails about orders are hidden.</Alert>}
      {value("campaign") && <Alert>Only the emails of one campaign. <Link href={`/marketing/campaigns/${value("campaign")}`} className="font-medium underline">Back to the campaign</Link></Alert>}
      {error != null && <Alert tone="error">{emailError(error, "The emails couldn't load. Try again.")}</Alert>}
      <DataTable
        list={list}
        tabs={<EmailTabs />}
        columns={COLUMNS}
        defaultSort="created"
        noun="email"
        searchLabel={seesOrders ? "Search by address, subject or order number" : seesCustomers ? "Search campaigns by address, or by order number" : "Search by order number or affiliate address"}
        filters={
          <>
            <Select aria-label="Email" value={value("kind")} onChange={(e) => go({ kind: e.target.value })} className="w-auto min-w-[150px] max-sm:flex-1">
              <option value="">Any email</option>
              {templates.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
              <option value="campaign">Campaigns</option>
              {templates.length > 0 && value("kind") && value("kind") !== "campaign" && !templates.some((t) => t.key === value("kind")) && <option value={value("kind")}>Deleted email</option>}
            </Select>
            <Select aria-label="Status" value={value("status")} onChange={(e) => go({ status: e.target.value })} className="w-auto min-w-[150px] max-sm:flex-1">
              <option value="">Any status</option>
              {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
          </>
        }
        empty={
          <EmptyState title="No emails yet">
            Emails to customers about their orders, to affiliates, and campaigns show up here. <Link href="/marketing/templates" className="font-medium text-primary hover:underline">Choose which ones to send</Link>
          </EmptyState>
        }
      />
    </div>
  );
}
