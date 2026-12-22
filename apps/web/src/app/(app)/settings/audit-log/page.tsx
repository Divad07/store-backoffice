"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Input, Select } from "@/components/ui/form";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/page";
import { PAGE_SIZE, Pagination } from "@/components/ui/pager";
import { Badge } from "@/components/ui/panel";
import { REASONS, type StockReason } from "@/lib/inventory";
import { api } from "@/lib/api";
import { cn, describeDevice, formatDateTime } from "@/lib/utils";

interface Entry {
  id: string;
  createdAt: string;
  action: string;
  targetId: string | null;
  email: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  actor: { id: string; name: string; email: string } | null;
}
interface Page { items: Entry[]; total: number; page: number; pages: number }

const ACTIONS: Record<string, { label: string; tone: "good" | "warn" | "bad" | "neutral" }> = {
  SIGN_IN_SUCCESS: { label: "Signed in", tone: "good" },
  SIGN_IN_PASSWORD_OK_2FA_PENDING: { label: "Password accepted, code pending", tone: "neutral" },
  SIGN_IN_FAILED: { label: "Wrong password", tone: "warn" },
  SIGN_IN_2FA_FAILED: { label: "Wrong or expired sign-in code", tone: "warn" },
  SIGN_IN_BLOCKED: { label: "Sign-in blocked", tone: "bad" },
  ACCOUNT_LOCKED: { label: "Account locked", tone: "bad" },
  SIGN_OUT: { label: "Logged out", tone: "neutral" },
  SIGN_OUT_EVERYWHERE: { label: "Logged out everywhere", tone: "neutral" },
  SESSION_REVOKED: { label: "Session ended", tone: "neutral" },
  SESSION_IDLE_TIMEOUT: { label: "Signed out for inactivity", tone: "neutral" },
  TWO_FACTOR_ENABLED: { label: "Two-step sign-in turned on", tone: "good" },
  TWO_FACTOR_METHOD_CHANGED: { label: "Sign-in method changed", tone: "warn" },
  PASSWORD_RESET_REQUESTED: { label: "Password reset requested", tone: "neutral" },
  PASSWORD_RESET: { label: "Password set", tone: "neutral" },
  PASSWORD_CHANGED: { label: "Password changed", tone: "neutral" },
  STAFF_INVITED: { label: "Staff invited", tone: "neutral" },
  STAFF_INVITE_RESENT: { label: "Invite sent again", tone: "neutral" },
  STAFF_ROLE_CHANGED: { label: "Role changed", tone: "neutral" },
  ROLE_PERMISSIONS_CHANGED: { label: "Role permissions changed", tone: "warn" },
  ROLE_CREATED: { label: "Role created", tone: "neutral" },
  ROLE_RENAMED: { label: "Role renamed", tone: "neutral" },
  ROLE_DELETED: { label: "Role deleted", tone: "warn" },
  STORE_SETTINGS_CHANGED: { label: "Store details changed", tone: "neutral" },
  SHIPPING_SETTINGS_CHANGED: { label: "Shipping settings changed", tone: "neutral" },
  PAYMENT_SETTINGS_CHANGED: { label: "Payment methods changed", tone: "neutral" },
  PRODUCT_CREATED: { label: "Product created", tone: "neutral" },
  PRODUCT_UPDATED: { label: "Product changed", tone: "neutral" },
  PRODUCTS_CHANNEL_CHANGED: { label: "Sales channel of products changed", tone: "neutral" },
  PRODUCT_DELETED: { label: "Product deleted", tone: "warn" },
  PRODUCT_TEXT_REQUESTED: { label: "AI product text requested", tone: "neutral" },
  PRICE_CHANGED: { label: "Price changed", tone: "warn" },
  CATALOG_IMPORTED: { label: "Products imported", tone: "neutral" },
  STOCK_ADJUSTED: { label: "Stock changed", tone: "neutral" },
  LOW_STOCK_LEVEL_CHANGED: { label: "Low-stock level changed", tone: "neutral" },
  CATALOG_GROUP_CREATED: { label: "Category or collection created", tone: "neutral" },
  CATALOG_GROUP_UPDATED: { label: "Category or collection changed", tone: "neutral" },
  CATALOG_GROUP_DELETED: { label: "Category or collection deleted", tone: "warn" },
  PAGE_CREATED: { label: "Page created", tone: "neutral" },
  PAGE_UPDATED: { label: "Page changed", tone: "neutral" },
  PAGE_DELETED: { label: "Page deleted", tone: "warn" },
  BANNER_CREATED: { label: "Banner created", tone: "neutral" },
  BANNER_UPDATED: { label: "Banner changed", tone: "neutral" },
  BANNER_DELETED: { label: "Banner deleted", tone: "warn" },
  BLOG_POST_CREATED: { label: "Blog post created", tone: "neutral" },
  BLOG_POST_UPDATED: { label: "Blog post changed", tone: "neutral" },
  BLOG_POST_DELETED: { label: "Blog post deleted", tone: "warn" },
  MEDIA_UPLOADED: { label: "Image uploaded", tone: "neutral" },
  MEDIA_UPDATED: { label: "Image details changed", tone: "neutral" },
  MEDIA_DELETED: { label: "Image deleted", tone: "warn" },
  WEBSITE_SETTINGS_CHANGED: { label: "Website settings changed", tone: "neutral" },
  CUSTOMER_CREATED: { label: "Customer added", tone: "neutral" },
  CUSTOMER_UPDATED: { label: "Customer changed", tone: "neutral" },
  CUSTOMER_DELETED: { label: "Customer deleted", tone: "warn" },
  CUSTOMER_EXPORTED: { label: "Customer data exported", tone: "warn" },
  CUSTOMER_NOTE_ADDED: { label: "Customer note added", tone: "neutral" },
  CUSTOMER_NOTE_DELETED: { label: "Customer note deleted", tone: "warn" },
  CUSTOMERS_EXPORTED: { label: "Customers exported", tone: "warn" },
  CUSTOMERS_IMPORTED: { label: "Customers imported", tone: "neutral" },
  CUSTOMERS_TAGGED: { label: "Tags added to customers", tone: "neutral" },
  ORDER_CREATED: { label: "Order placed", tone: "neutral" },
  ORDERS_EXPORTED: { label: "Orders exported", tone: "warn" },
  ORDERS_ARCHIVED: { label: "Orders archived", tone: "neutral" },
  ORDERS_UNARCHIVED: { label: "Orders unarchived", tone: "neutral" },
  ORDERS_TAGGED: { label: "Tags added to orders", tone: "neutral" },
  ORDER_TAGS_CHANGED: { label: "Order tags changed", tone: "neutral" },
  ORDER_NOTE_CHANGED: { label: "Order note changed", tone: "neutral" },
  ORDER_CONTACT_CHANGED: { label: "Order contact details changed", tone: "neutral" },
  ORDER_EDITED: { label: "Order edited", tone: "neutral" },
  ORDER_HELD: { label: "Order put on hold", tone: "warn" },
  ORDER_RELEASED: { label: "Order hold released", tone: "neutral" },
  ORDER_PAID: { label: "Order paid", tone: "good" },
  ORDER_REFUNDED: { label: "Order refunded", tone: "warn" },
  ORDER_SHIPPED: { label: "Order shipped", tone: "neutral" },
  ORDER_DELIVERED: { label: "Order delivered", tone: "neutral" },
  ORDER_RETURNED: { label: "Order returned", tone: "warn" },
  ORDER_CANCELLED: { label: "Order cancelled", tone: "warn" },
  ORDER_NOTE_ADDED: { label: "Order note added", tone: "neutral" },
  ORDER_NOTE_DELETED: { label: "Order note deleted", tone: "warn" },
  ORDER_EMAIL_RESENT: { label: "Order email sent again", tone: "neutral" },
  ORDER_EMAIL_SENT: { label: "Order email sent by staff", tone: "neutral" },
  TICKET_CREATED: { label: "Ticket created", tone: "neutral" },
  TICKET_UPDATED: { label: "Ticket changed", tone: "neutral" },
  TICKET_CLOSED: { label: "Ticket closed", tone: "neutral" },
  TICKET_REOPENED: { label: "Ticket reopened", tone: "neutral" },
  TICKET_NOTE_ADDED: { label: "Ticket note added", tone: "neutral" },
  TICKET_NOTE_DELETED: { label: "Ticket note deleted", tone: "warn" },
  TICKET_REPLIED: { label: "Ticket replied to", tone: "neutral" },
  TICKET_CUSTOMER_MESSAGE_ADDED: { label: "Customer message added to ticket", tone: "neutral" },
  TICKET_MESSAGE_DELETED: { label: "Ticket message deleted", tone: "warn" },
  RETURN_CREATED: { label: "Return created", tone: "neutral" },
  RETURN_UPDATED: { label: "Return changed", tone: "neutral" },
  RETURN_APPROVED: { label: "Return approved", tone: "neutral" },
  RETURN_REJECTED: { label: "Return rejected", tone: "warn" },
  RETURN_RECEIVED: { label: "Return received", tone: "neutral" },
  RETURN_CLOSED: { label: "Return closed", tone: "good" },
  RETURN_CANCELLED: { label: "Return cancelled", tone: "warn" },
  RETURN_NOTE_ADDED: { label: "Return note added", tone: "neutral" },
  RETURN_NOTE_DELETED: { label: "Return note deleted", tone: "warn" },
  CANNED_REPLY_CREATED: { label: "Canned reply created", tone: "neutral" },
  CANNED_REPLY_UPDATED: { label: "Canned reply changed", tone: "neutral" },
  CANNED_REPLY_DELETED: { label: "Canned reply deleted", tone: "warn" },
  EMAIL_TEMPLATE_CREATED: { label: "Email template created", tone: "neutral" },
  EMAIL_TEMPLATE_RENAMED: { label: "Email template renamed", tone: "neutral" },
  EMAIL_TEMPLATE_DELETED: { label: "Email template deleted", tone: "warn" },
  EMAIL_TEMPLATE_PUBLISHED: { label: "Email template published", tone: "neutral" },
  EMAIL_SWITCHED_ON: { label: "Email switched on", tone: "neutral" },
  EMAIL_SWITCHED_OFF: { label: "Email switched off", tone: "warn" },
  DISCOUNT_CREATED: { label: "Discount added", tone: "neutral" },
  DISCOUNT_UPDATED: { label: "Discount changed", tone: "neutral" },
  DISCOUNT_DELETED: { label: "Discount deleted", tone: "warn" },
  AFFILIATE_CREATED: { label: "Affiliate added", tone: "neutral" },
  AFFILIATE_UPDATED: { label: "Affiliate changed", tone: "neutral" },
  AFFILIATE_DELETED: { label: "Affiliate deleted", tone: "warn" },
  AFFILIATE_PAID: { label: "Affiliate payout recorded", tone: "good" },
  CUSTOMER_SUBSCRIBED: { label: "Marketing consent recorded", tone: "neutral" },
  CUSTOMER_UNSUBSCRIBED: { label: "Customer unsubscribed by staff", tone: "neutral" },
  CAMPAIGN_CREATED: { label: "Campaign created", tone: "neutral" },
  CAMPAIGN_DELETED: { label: "Campaign deleted", tone: "warn" },
  CAMPAIGN_SENT: { label: "Campaign sent", tone: "good" },
  CAMPAIGN_SCHEDULED: { label: "Campaign scheduled", tone: "neutral" },
  CAMPAIGN_CANCELLED: { label: "Campaign schedule cancelled", tone: "warn" },
  CAMPAIGN_STOPPED: { label: "Campaign stopped", tone: "warn" },
  STAFF_DISABLED: { label: "Account disabled", tone: "bad" },
  STAFF_ENABLED: { label: "Account enabled", tone: "neutral" },
  STAFF_SESSIONS_ENDED: { label: "Sessions ended by owner", tone: "neutral" },
};

export default function AuditLogPage() {
  const { me } = useSession();
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (me.permissions.settings !== "edit") return;
    let current = true;
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (action) params.set("action", action);
    if (q) params.set("q", q);
    api<Page>(`/audit-logs?${params}`)
      .then((d) => { if (current) { setData(d); setError(null); } })
      .catch((e: Error) => { if (current) setError(e.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [page, action, q, me.permissions.settings]);

  if (me.permissions.settings !== "edit") return <ModulePlaceholder moduleKey="settings" />;

  const clear = () => { setPage(1); setAction(""); setQ(""); setQuery(""); };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Audit log" description="Sign-ins, staff changes and changes to the store, newest first." />

      {error && <Alert tone="error">{error}</Alert>}

      <section className="list-card">
        <div className="page-x flex flex-wrap items-center gap-2 border-b border-line py-2.5">
          <form role="search" className="relative min-w-0 flex-1 basis-full sm:max-w-sm sm:basis-64" onSubmit={(e) => { e.preventDefault(); setPage(1); setQ(query.trim()); }}>
            <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-faint" aria-hidden />
            <Input type="search" enterKeyHint="search" aria-label="Search by name, email or IP" placeholder="Search by name, email or IP" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
            <button type="submit" className="sr-only">Search</button>
          </form>
          <Select aria-label="Event type" value={action} onChange={(e) => { setPage(1); setAction(e.target.value); }} className="w-auto min-w-0 max-sm:flex-1 sm:w-[240px]">
            <option value="">All events</option>
            {Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
          {(action || q) && <Button type="button" variant="ghost" onClick={clear}>Clear</Button>}
        </div>

        {data?.items.length === 0 ? (
          <EmptyState title="No events match" action={<Button variant="secondary" onClick={clear}>Clear filters</Button>} />
        ) : (
          <table className="w-full text-sm" aria-busy={loading}>
            <thead className="sticky top-14 z-10 bg-sunken text-left text-xs text-muted shadow-[inset_0_-1px_0_var(--color-line)]">
              <tr>
                <th scope="col" className="h-9 pl-[var(--page-x)] pr-3 font-medium max-md:hidden">When</th>
                <th scope="col" className="h-9 px-3 font-medium max-md:pl-[var(--page-x)]">Event</th>
                <th scope="col" className="px-3 font-medium max-lg:pr-[var(--page-x)]">Who</th>
                <th scope="col" className="px-3 font-medium max-lg:hidden">Device</th>
                <th scope="col" className="pl-3 pr-[var(--page-x)] font-medium max-lg:hidden">IP address</th>
              </tr>
            </thead>
            <tbody className={cn("divide-y divide-line-soft transition-opacity", loading && data && "opacity-50")}>
              {!data && !error && Array.from({ length: 10 }, (_, i) => <tr key={i}><td colSpan={5} className="page-x py-3.5"><Skeleton className="h-4" /></td></tr>)}
              {data?.items.map((e) => {
                const a = ACTIONS[e.action] ?? { label: e.action, tone: "neutral" as const };
                const device = e.userAgent ? describeDevice(e.userAgent) : "—";
                const when = formatDateTime(e.createdAt);
                return (
                  <tr key={e.id} className="align-top hover:bg-sunken">
                    <td className="whitespace-nowrap py-2.5 pl-[var(--page-x)] pr-3 leading-[22px] text-ink-soft max-md:hidden">{when}</td>
                    <td className="px-3 py-2.5 max-md:pl-[var(--page-x)]">
                      <Badge dot tone={a.tone}>{a.label}</Badge>
                      <p className="mt-1 text-note text-muted md:hidden">{when}</p>
                      <RecordDetail entry={e} />
                    </td>
                    <td className="px-3 py-2.5 leading-[22px] max-lg:pr-[var(--page-x)]">
                      {e.actor ? (
                        <span className="font-medium">{e.actor.name}</span>
                      ) : (
                        <span className="text-muted">{e.metadata?.via === "seed" ? "Setup script" : "Not signed in"}</span>
                      )}
                      {e.email && (!e.actor || e.actor.email !== e.email) && <span className="block break-all text-note text-muted">{e.email}</span>}
                      <span className="block text-note text-muted lg:hidden">{device}{e.ipAddress && <span className="block break-all">{e.ipAddress}</span>}</span>
                    </td>
                    <td className="px-3 py-2.5 leading-[22px] text-ink-soft max-lg:hidden">{device}</td>
                    <td className="py-2.5 pl-3 pr-[var(--page-x)] leading-[22px] text-ink-soft max-lg:hidden">{e.ipAddress ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {data && data.items.length > 0 && (
          <Pagination className="page-x" page={data.page} pages={data.pages} total={data.total} shown={data.items.length} noun="event" onPage={(p) => { setPage(p); window.scrollTo({ top: 0 }); }} />
        )}
      </section>
    </div>
  );
}

/** The store settings as their screens call them. */
const STORE_FIELD_LABELS: Record<string, string> = {
  name: "Store name", legalName: "Legal name", contactEmail: "Store email", phone: "Store phone", addressLine1: "Address", addressLine2: "Address",
  city: "City", region: "Region", postalCode: "Postal code", country: "Country", currency: "Currency", timezone: "Time zone", shipsFrom: "Location",
  taxName: "Tax name", taxRate: "Tax rate", taxId: "Tax ID", websiteUrl: "Website", locale: "Format for customers", requireEmail: "Email required",
  requirePhone: "Phone required", defaultChannel: "Default channel", invoiceNote: "Invoice note", refundPolicyId: "Refund policy",
  privacyPolicyId: "Privacy policy", shippingPolicyId: "Shipping policy", termsPolicyId: "Terms of service",
};

/** What a catalog or content event was about: the product, page, post, banner or image, and for prices the old and new amounts. */
function RecordDetail({ entry }: { entry: Entry }) {
  if (entry.action.startsWith("CUSTOMER_")) return <CustomerDetail entry={entry} />;
  if (entry.action.startsWith("ORDER_")) return <OrderDetail entry={entry} />;
  if (entry.action.startsWith("TICKET_")) {
    const how = entry.action === "TICKET_REPLIED" ? [entry.metadata?.emailed ? "emailed" : "not emailed", entry.metadata?.closed && "and closed"].filter(Boolean).join(" ") : entry.metadata?.reopened ? "reopened it" : "";
    return <p className="mt-1 text-note"><Link href={`/support/${entry.targetId}`} className="font-medium text-primary hover:underline">Open ticket T-{String(entry.metadata?.number)}</Link>{how && <span className="text-muted">, {how}</span>}</p>;
  }
  if (entry.action.startsWith("RETURN_")) {
    const m = (entry.metadata ?? {}) as { number?: number; order?: number; amount?: string; received?: number; restocked?: number; resolution?: string | null };
    const how = [m.amount, m.received !== undefined && `${m.received} received, ${m.restocked ?? 0} back in stock`].filter(Boolean).join(", ");
    return <p className="mt-1 max-w-[320px] text-note"><Link href={`/support/returns/${entry.targetId}`} className="font-medium text-primary hover:underline">Open return RMA-{String(m.number)}</Link><span className="text-muted">, order #{String(m.order)}{how && `, ${how}`}</span></p>;
  }
  if (entry.action.startsWith("CANNED_REPLY_")) return <p className="mt-1 max-w-[320px] break-words text-note">{entry.action === "CANNED_REPLY_DELETED" ? String(entry.metadata?.title) : <Link href="/support/replies" className="font-medium text-primary hover:underline">{String(entry.metadata?.title)}</Link>}</p>;
  if (entry.action === "WEBSITE_SETTINGS_CHANGED") {
    const [from, to] = (entry.metadata?.changed as { googleAnalyticsId?: (string | null)[] } | undefined)?.googleAnalyticsId ?? [];
    return <p className="mt-1 max-w-[320px] break-words text-note text-muted">Google Analytics: {from ?? "off"} → {to ?? "off"}</p>;
  }
  if (entry.action === "PAYMENT_SETTINGS_CHANGED") {
    const [, to] = ((entry.metadata?.changed ?? {}) as { methods?: [string[], string[]] }).methods ?? [];
    return <p className="mt-1 max-w-[320px] break-words text-note text-muted">Methods: {to?.length ? to.map((m) => m.split(": ")[0]).join(", ") : "none"}</p>;
  }
  if (entry.action === "STORE_SETTINGS_CHANGED") {
    const fields = Object.keys((entry.metadata?.changed ?? {}) as Record<string, unknown>);
    if (!fields.length) return null;
    return <p className="mt-1 max-w-[320px] break-words text-note text-muted">{[...new Set(fields.map((f) => STORE_FIELD_LABELS[f] ?? f))].join(", ")}</p>;
  }
  if (entry.action === "SHIPPING_SETTINGS_CHANGED") {
    const changed = (entry.metadata?.changed ?? {}) as { rates?: [string[], string[]]; carriers?: [string[], string[]] };
    const list = (items: string[]) => (items.length ? items.join(", ") : "none");
    return (
      <div className="mt-1 max-w-[320px] space-y-0.5 break-words text-note text-muted">
        {changed.rates && <p>Rates: {list(changed.rates[1])}</p>}
        {changed.carriers && <p>Carriers: {list(changed.carriers[1])}</p>}
      </div>
    );
  }
  if (entry.action.startsWith("EMAIL_")) {
    // Entries from before emails had names only have the key, such as "order_shipped".
    const { template = "", version, from, name = template.replaceAll("_", " ") } = (entry.metadata ?? {}) as { template?: string; name?: string; version?: number; from?: string };
    return (
      <p className="mt-1 max-w-[320px] break-words text-note text-muted">
        {from && `${from} → `}
        {entry.action === "EMAIL_TEMPLATE_DELETED" ? name : <Link href={`/marketing/templates/${template}`} className="font-medium text-primary hover:underline">{name}</Link>}
        {version ? `, version ${version}` : ""}
      </p>
    );
  }
  if (entry.action === "STOCK_ADJUSTED" || entry.action === "LOW_STOCK_LEVEL_CHANGED") {
    const { name, sku, from, to, reason } = (entry.metadata ?? {}) as { name?: string; sku?: string; from?: number; to?: number; reason?: StockReason };
    return (
      <div className="mt-1 max-w-[320px] text-note text-muted">
        <p className="break-words">{name}</p>
        <p className="break-words">{sku}: {from} → {to}{reason && `, ${REASONS[reason].toLowerCase()}`}</p>
      </div>
    );
  }
  if (!/^(PRODUCT_|PRICE_|CATALOG_|PAGE_|BANNER_|BLOG_POST_|MEDIA_|DISCOUNT_)/.test(entry.action) || !entry.metadata) return null;
  const m = entry.metadata as { name?: string; status?: string; image?: string; images?: number; created?: number; updated?: number; prices?: { sku: string; from: string; to: string }[] };
  const prices = m.prices ?? [];
  return (
    <div className="mt-1 max-w-[320px] text-note text-muted">
      {m.name && <p className="break-words">{m.name}</p>}
      {m.status && <p>Saved as {m.status}</p>}
      {m.image && <p>Image {m.image}</p>}
      {m.images && <p>Descriptions for {m.images === 1 ? "1 image" : `${m.images} images`}</p>}
      {entry.action === "CATALOG_IMPORTED" && <p>{m.created} created, {m.updated} updated</p>}
      {prices.slice(0, 5).map((p) => <p key={p.sku} className="break-words">{p.sku}: {p.from} → {p.to}</p>)}
      {prices.length > 5 && <p>and {prices.length - 5} more</p>}
    </div>
  );
}

/** Customer entries hold no names, so a deleted customer leaves nothing behind: they link to the record instead. */
function CustomerDetail({ entry }: { entry: Entry }) {
  const fields = (entry.metadata?.fields as string[] | undefined) ?? [];
  return (
    <div className="mt-1 max-w-[320px] text-note text-muted">
      {fields.length > 0 && <p>Changed: {fields.join(", ")}</p>}
      {entry.action === "CUSTOMER_DELETED"
        ? <p className="break-all">Record {entry.targetId}</p>
        : <Link href={`/customers/${entry.targetId}`} className="font-medium text-primary hover:underline">Open customer</Link>}
    </div>
  );
}

function OrderDetail({ entry }: { entry: Entry }) {
  const m = (entry.metadata ?? {}) as { number?: number; amount?: string; email?: string; restocked?: boolean };
  return (
    <div className="mt-1 max-w-[320px] text-note text-muted">
      {m.amount && <p>{m.amount}</p>}
      {m.email && <p className="break-words">{m.email}</p>}
      {m.restocked !== undefined && <p>{m.restocked ? "Products put back in stock" : "Products not put back in stock"}</p>}
      <Link href={`/orders/${entry.targetId}`} className="font-medium text-primary hover:underline">Open order #{m.number}</Link>
    </div>
  );
}
