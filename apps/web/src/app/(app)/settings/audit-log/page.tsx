"use client";

import { BackLink } from "@/components/ui/back-link";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Input, Select } from "@/components/ui/form";
import { Badge, Panel } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { describeDevice, formatDateTime } from "@/lib/utils";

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
  PRODUCT_CREATED: { label: "Product created", tone: "neutral" },
  PRODUCT_UPDATED: { label: "Product changed", tone: "neutral" },
  PRODUCT_DELETED: { label: "Product deleted", tone: "warn" },
  PRICE_CHANGED: { label: "Price changed", tone: "warn" },
  CATALOG_IMPORTED: { label: "Products imported", tone: "neutral" },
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
  CUSTOMER_CREATED: { label: "Customer added", tone: "neutral" },
  CUSTOMER_UPDATED: { label: "Customer changed", tone: "neutral" },
  CUSTOMER_DELETED: { label: "Customer deleted", tone: "warn" },
  CUSTOMER_EXPORTED: { label: "Customer data exported", tone: "warn" },
  CUSTOMER_NOTE_ADDED: { label: "Customer note added", tone: "neutral" },
  CUSTOMER_NOTE_DELETED: { label: "Customer note deleted", tone: "warn" },
  ORDER_CREATED: { label: "Order placed", tone: "neutral" },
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
  EMAIL_TEMPLATE_CREATED: { label: "Email template created", tone: "neutral" },
  EMAIL_TEMPLATE_RENAMED: { label: "Email template renamed", tone: "neutral" },
  EMAIL_TEMPLATE_DELETED: { label: "Email template deleted", tone: "warn" },
  EMAIL_TEMPLATE_PUBLISHED: { label: "Email template published", tone: "neutral" },
  EMAIL_SWITCHED_ON: { label: "Email switched on", tone: "neutral" },
  EMAIL_SWITCHED_OFF: { label: "Email switched off", tone: "warn" },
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
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (me.permissions.settings !== "edit") return;
    const params = new URLSearchParams({ page: String(page), pageSize: "25" });
    if (action) params.set("action", action);
    if (q) params.set("q", q);
    api<Page>(`/audit-logs?${params}`).then(setData).catch((e: Error) => setError(e.message));
  }, [page, action, q, me.permissions.settings]);

  if (me.permissions.settings !== "edit") return <ModulePlaceholder moduleKey="settings" />;

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <div>
        <BackLink href="/settings">Back to Settings</BackLink>
        <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.02em]">Audit log</h1>
      </div>

      <form className="flex flex-wrap gap-3" onSubmit={(e) => { e.preventDefault(); setPage(1); setQ(query.trim()); }}>
        <label className="sr-only" htmlFor="audit-search">Search by name, email or IP</label>
        <Input id="audit-search" placeholder="Search by name, email or IP" value={query} onChange={(e) => setQuery(e.target.value)} className="w-full sm:max-w-xs" />
        <label className="sr-only" htmlFor="audit-action">Event type</label>
        <Select id="audit-action" value={action} onChange={(e) => { setPage(1); setAction(e.target.value); }} className="min-w-0 flex-1 sm:max-w-[260px]">
          <option value="">All events</option>
          {Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Select>
        <Button type="submit" variant="secondary">Search</Button>
      </form>

      {error && <Alert tone="error">{error}</Alert>}

      <Panel className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="text-left text-[13px] text-muted">
              <th className="px-5 py-3 font-medium">When</th>
              <th className="px-3 py-3 font-medium">Event</th>
              <th className="px-3 py-3 font-medium">Who</th>
              <th className="px-3 py-3 font-medium">Device</th>
              <th className="px-5 py-3 font-medium">IP address</th>
            </tr>
          </thead>
          <tbody>
            {data === null && <tr><td colSpan={5} className="px-5 py-6 text-muted">Loading…</td></tr>}
            {data?.items.length === 0 && <tr><td colSpan={5} className="px-5 py-6 text-muted">No events match these filters.</td></tr>}
            {data?.items.map((e) => {
              const a = ACTIONS[e.action] ?? { label: e.action, tone: "neutral" as const };
              return (
                <tr key={e.id} className="border-t border-line-soft align-top">
                  <td className="whitespace-nowrap px-5 py-3 text-ink-soft">{formatDateTime(e.createdAt)}</td>
                  <td className="px-3 py-3"><Badge tone={a.tone} className="whitespace-nowrap">{a.label}</Badge><RecordDetail entry={e} /></td>
                  <td className="px-3 py-3">
                    {e.actor ? (
                      <span className="font-medium">{e.actor.name}</span>
                    ) : (
                      <span className="text-muted">{e.metadata?.via === "seed" ? "Setup script" : "Not signed in"}</span>
                    )}
                    {e.email && (!e.actor || e.actor.email !== e.email) && <span className="block text-[13px] text-muted">{e.email}</span>}
                  </td>
                  <td className="px-3 py-3 text-ink-soft">{e.userAgent ? describeDevice(e.userAgent) : "—"}</td>
                  <td className="px-5 py-3 text-ink-soft">{e.ipAddress ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>

      {data && data.pages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted">Page {data.page} of {data.pages}, {data.total} events</span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</Button>
            <Button variant="secondary" size="sm" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Older</Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** What a catalog or content event was about: the product, page, post, banner or image, and for prices the old and new amounts. */
function RecordDetail({ entry }: { entry: Entry }) {
  if (entry.action.startsWith("CUSTOMER_")) return <CustomerDetail entry={entry} />;
  if (entry.action.startsWith("ORDER_")) return <OrderDetail entry={entry} />;
  if (entry.action.startsWith("EMAIL_")) {
    // Entries from before emails had names only have the key, such as "order_shipped".
    const { template = "", version, from, name = template.replaceAll("_", " ") } = (entry.metadata ?? {}) as { template?: string; name?: string; version?: number; from?: string };
    return (
      <p className="mt-1 max-w-[320px] break-words text-[13px] text-muted">
        {from && `${from} → `}
        {entry.action === "EMAIL_TEMPLATE_DELETED" ? name : <Link href={`/marketing/templates/${template}`} className="font-semibold text-shelf hover:underline">{name}</Link>}
        {version ? `, version ${version}` : ""}
      </p>
    );
  }
  if (!/^(PRODUCT_|PRICE_|CATALOG_|PAGE_|BANNER_|BLOG_POST_|MEDIA_)/.test(entry.action) || !entry.metadata) return null;
  const m = entry.metadata as { name?: string; status?: string; image?: string; created?: number; updated?: number; prices?: { sku: string; from: string; to: string }[] };
  const prices = m.prices ?? [];
  return (
    <div className="mt-1 max-w-[320px] text-[13px] text-muted">
      {m.name && <p className="break-words">{m.name}</p>}
      {m.status && <p>Saved as {m.status}</p>}
      {m.image && <p>Image {m.image}</p>}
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
    <div className="mt-1 max-w-[320px] text-[13px] text-muted">
      {fields.length > 0 && <p>Changed: {fields.join(", ")}</p>}
      {entry.action === "CUSTOMER_DELETED"
        ? <p className="break-all">Record {entry.targetId}</p>
        : <Link href={`/customers/${entry.targetId}`} className="font-semibold text-shelf hover:underline">Open customer</Link>}
    </div>
  );
}

function OrderDetail({ entry }: { entry: Entry }) {
  const m = (entry.metadata ?? {}) as { number?: number; amount?: string; email?: string; restocked?: boolean };
  return (
    <div className="mt-1 max-w-[320px] text-[13px] text-muted">
      {m.amount && <p>{m.amount}</p>}
      {m.email && <p className="break-words">{m.email}</p>}
      {m.restocked !== undefined && <p>{m.restocked ? "Products put back in stock" : "Products not put back in stock"}</p>}
      <Link href={`/orders/${entry.targetId}`} className="font-semibold text-shelf hover:underline">Open order #{m.number}</Link>
    </div>
  );
}
