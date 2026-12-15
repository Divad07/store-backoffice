"use client";

import { Mail } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { DataTable, rowLink, type Column } from "@/components/ui/data-table";
import { Alert, Select } from "@/components/ui/form";
import { api } from "@/lib/api";
import { emailError, STATUSES, type LoggedEmail, type TemplateSummary } from "@/lib/emails";
import { canView } from "@/lib/permissions";
import { useList } from "@/lib/use-list";
import { formatDateTime } from "@/lib/utils";
import { EmailBadge, MarketingHeading } from "../marketing-heading";

const FILTERS = ["q", "kind", "status"] as const;

const COLUMNS: Column<LoggedEmail>[] = [
  {
    label: "To",
    main: true,
    cell: (e) => (
      <>
        <Link href={`/marketing/emails/${e.id}`} className={rowLink}>{e.toEmail ?? "Deleted customer"}</Link>
        <span className="block truncate text-[13px] text-muted">{e.subject || e.name}</span>
        <span className="block truncate text-[13px] text-muted md:hidden">{formatDateTime(e.createdAt)}</span>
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
  const list = useList<LoggedEmail>({ path: "/marketing/emails", endpoint: "/marketing/emails", filters: FILTERS, enabled: allowed });
  const { value, go, error } = list;
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);

  // Only for the filter: without them the log still works.
  useEffect(() => {
    if (allowed) api<TemplateSummary[]>("/marketing/templates").then((all) => setTemplates(all.filter((t) => t.trigger !== "layout"))).catch(() => {});
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="marketing" />;

  return (
    <div className="mx-auto max-w-[1180px] space-y-5">
      <MarketingHeading current="/marketing/emails" />
      {!seesOrders && <Alert>Your role can&apos;t see orders, so addresses and contents are hidden.</Alert>}
      {error != null && <Alert tone="error">{emailError(error, "The emails couldn't load. Try again.")}</Alert>}
      <DataTable
        list={list}
        columns={COLUMNS}
        defaultSort="created"
        noun="email"
        searchLabel={seesOrders ? "Search by address, subject or order number" : "Search by order number"}
        filters={
          <>
            <Select aria-label="Email" value={value("kind")} onChange={(e) => go({ kind: e.target.value })} className="w-auto min-w-[150px] max-sm:flex-1">
              <option value="">Any email</option>
              {templates.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
              {templates.length > 0 && value("kind") && !templates.some((t) => t.key === value("kind")) && <option value={value("kind")}>Deleted email</option>}
            </Select>
            <Select aria-label="Status" value={value("status")} onChange={(e) => go({ status: e.target.value })} className="w-auto min-w-[150px] max-sm:flex-1">
              <option value="">Any status</option>
              {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
          </>
        }
        empty={
          <>
            <Mail className="mx-auto size-8 text-faint" aria-hidden />
            <p className="mt-3 text-base font-semibold text-ink">No emails yet</p>
            <p className="mx-auto mt-1 max-w-[46ch]">Emails to customers about their orders show up here. <Link href="/marketing/templates" className="font-semibold text-shelf hover:underline">Choose which ones to send</Link></p>
          </>
        }
      />
    </div>
  );
}
