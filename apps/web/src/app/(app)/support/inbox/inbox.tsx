"use client";

import { ArrowLeft, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/feedback";
import { Alert, Input } from "@/components/ui/form";
import { EmptyState, PageHeader, Segmented, Skeleton } from "@/components/ui/page";
import { Badge } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { orderError } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { ticketName, type Ticket, type TicketStats, type TicketSummary } from "@/lib/tickets";
import type { ListPage } from "@/lib/use-list";
import { cn, formatDateTime, timeAgo } from "@/lib/utils";
import { Conversation } from "../conversation";
import { NeedsReplyBadge, TicketBadge } from "../ticket-list";

type View = "needed" | "waiting" | "closed";
/** Waiting longest first where staff owe an answer; elsewhere what moved last. */
const QUERIES: Record<View, string> = {
  needed: "status=open&reply=needed&sort=activity&dir=asc",
  waiting: "status=open&reply=sent&sort=activity&dir=desc",
  closed: "status=closed&sort=activity&dir=desc",
};
const EMPTY: Record<View, { title: string; text: string }> = {
  needed: { title: "All caught up", text: "No customer is waiting for a reply." },
  waiting: { title: "Nothing waiting on customers", text: "Tickets you replied to stay here until the customer answers or you close them." },
  closed: { title: "No closed tickets", text: "Closed tickets show up here." },
};
const PAGE_SIZE = 50;
const REFRESH_MS = 60_000;

const isView = (v: string | null): v is View => v === "needed" || v === "waiting" || v === "closed";

/** Open tickets on the left, the one being answered on the right. */
export function Inbox() {
  const { me } = useSession();
  const router = useRouter();
  const search = useSearchParams();
  const allowed = canView(me.permissions, "support");
  const canEdit = me.permissions.support === "edit";
  const view: View = isView(search.get("view")) ? (search.get("view") as View) : "needed";
  const selected = search.get("ticket");
  const q = search.get("q") ?? "";

  const [query, setQuery] = useState(q);
  const [list, setList] = useState<{ items: TicketSummary[]; total: number; page: number; pages: number } | null>(null);
  const [stats, setStats] = useState<TicketStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  /** Change some of the address; an empty value removes it. */
  const go = useCallback((changes: Record<string, string | null>) => {
    const next = new URLSearchParams(search.toString());
    for (const [name, v] of Object.entries(changes)) if (v) next.set(name, v); else next.delete(name);
    router.replace(next.size ? `/support/inbox?${next}` : "/support/inbox", { scroll: false });
  }, [router, search]);

  // The first page again, for the view and search in the address. Quietly, when `quiet`.
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setList(null);
    try {
      const [page, numbers] = await Promise.all([
        api<ListPage<TicketSummary>>(`/support/tickets?${QUERIES[view]}&pageSize=${PAGE_SIZE}${q ? `&q=${encodeURIComponent(q)}` : ""}`),
        api<TicketStats>("/support/tickets/stats"),
      ]);
      setList(page);
      setStats(numbers);
      setError(null);
    } catch (err) {
      if (!quiet) setError(orderError(err, "The inbox couldn't load. Try again."));
    }
  }, [view, q]);

  useEffect(() => {
    if (!allowed) return;
    void load();
    // Someone else may answer meanwhile.
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(true); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [allowed, load]);

  // Typing searches after a pause.
  useEffect(() => {
    if (query === q) return;
    const timer = setTimeout(() => go({ q: query.trim() || null }), 300);
    return () => clearTimeout(timer);
  }, [query, q, go]);

  if (!allowed) return <ModulePlaceholder moduleKey="support" />;

  async function loadMore() {
    if (!list) return;
    setMore(true);
    try {
      const page = await api<ListPage<TicketSummary>>(`/support/tickets?${QUERIES[view]}&pageSize=${PAGE_SIZE}&page=${list.page + 1}${q ? `&q=${encodeURIComponent(q)}` : ""}`);
      setList((l) => l && { ...page, items: [...l.items, ...page.items.filter((t) => !l.items.some((x) => x.id === t.id))] });
    } catch (err) {
      setError(orderError(err, "More tickets couldn't load. Try again."));
    }
    setMore(false);
  }

  /** A change on the right shows on the left at once; the list itself is fetched again behind it. */
  function changed(ticket: Ticket) {
    setList((l) => l && {
      ...l,
      items: l.items.map((t) => {
        if (t.id !== ticket.id) return t;
        const last = ticket.messages.at(-1);
        return { ...t, subject: ticket.subject, status: ticket.status, needsReply: ticket.needsReply, lastMessageAt: ticket.lastMessageAt, ...(last ? { last: { from: last.from, text: last.text.replace(/\s+/g, " ").slice(0, 160) } } : {}) };
      }),
    });
    void load(true);
  }

  const views = [
    { value: "needed", label: stats ? `Needs reply (${stats.needsReply.toLocaleString("en")})` : "Needs reply" },
    { value: "waiting", label: "Waiting on customer" },
    { value: "closed", label: "Closed" },
  ] as const;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Inbox"
        description={!canEdit && "You can read conversations but not reply."}
        actions={canEdit && <Button asChild variant="secondary"><Link href="/support/new">Create ticket</Link></Button>}
      />
      {error && <Alert tone="error">{error}</Alert>}

      <div className="grid min-h-[560px] grid-cols-1 gap-4 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
        <section aria-label="Tickets" className={cn("list-card flex min-h-0 flex-col lg:max-h-[calc(100vh-180px)]", selected && "max-lg:hidden")}>
          <div className="space-y-2 border-b border-line p-3">
            <Segmented label="Which tickets" options={views} value={view} onChange={(v) => go({ view: v === "needed" ? null : v })} />
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <Input type="search" aria-label="Search tickets" placeholder="Search by number, subject or customer" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
            </div>
          </div>
          {!list ? (
            !error && <div role="status" aria-label="Loading tickets" className="space-y-2 p-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>
          ) : list.items.length === 0 ? (
            <EmptyState title={q ? "No tickets match" : EMPTY[view].title}>{q ? "Try another search." : EMPTY[view].text}</EmptyState>
          ) : (
            <ul className="min-h-0 flex-1 divide-y divide-line-soft overflow-y-auto">
              {list.items.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    aria-current={t.id === selected ? "true" : undefined}
                    onClick={() => go({ ticket: t.id })}
                    className={cn("block w-full px-3.5 py-2.5 text-left hover:bg-sunken", t.id === selected && "bg-primary-tint/50 hover:bg-primary-tint/50")}
                  >
                    <span className="flex items-baseline gap-2">
                      <span className={cn("min-w-0 flex-1 truncate text-sm", t.needsReply && t.status === "open" ? "font-semibold" : "font-medium")}>{t.customer.name}</span>
                      <time dateTime={t.lastMessageAt} title={formatDateTime(t.lastMessageAt)} className="shrink-0 text-xs text-muted">{timeAgo(t.lastMessageAt)}</time>
                    </span>
                    <span className="block truncate text-sm">{ticketName(t)} · {t.subject}</span>
                    <span className="block truncate text-note text-muted">{t.last.from === "staff" && "Reply: "}{t.last.text}</span>
                  </button>
                </li>
              ))}
              {list.page < list.pages && (
                <li className="p-3 text-center"><Button type="button" variant="secondary" size="sm" loading={more} onClick={loadMore}>Show more</Button></li>
              )}
            </ul>
          )}
        </section>

        <section aria-label="Conversation" className={cn("min-w-0", !selected && "max-lg:hidden")}>
          {selected
            ? <Pane key={selected} ticketId={selected} canEdit={canEdit} onBack={() => go({ ticket: null })} onChange={changed} />
            : <div className="list-card grid h-full place-items-center"><EmptyState title="Choose a ticket">Its conversation shows here, with a box to reply in.</EmptyState></div>}
        </section>
      </div>
    </div>
  );
}

/** The chosen ticket: who and what it is about, and the conversation. */
function Pane({ ticketId, canEdit, onBack, onChange }: { ticketId: string; canEdit: boolean; onBack: () => void; onChange: (ticket: Ticket) => void }) {
  const { me } = useSession();
  const toast = useToast();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload: boolean } | null>(null);

  useEffect(() => {
    api<Ticket>(`/support/tickets/${ticketId}`)
      .then(setTicket)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError({ text: orderError(e, "The ticket couldn't load. Try again."), reload: false })));
  }, [ticketId]);

  function show(next: Ticket) {
    setTicket(next);
    onChange(next);
  }

  async function status(to: "closed" | "reopened") {
    if (!ticket) return;
    setBusy(true);
    setError(null);
    try {
      show(await api<Ticket>(`/support/tickets/${ticket.id}/${to}`, { method: "POST", json: { updatedAt: ticket.updatedAt } }));
      toast(to === "closed" ? "Ticket closed." : "Ticket reopened.");
    } catch (err) {
      setError({ text: orderError(err, "That didn't work. Try again."), reload: err instanceof ApiError && (err.code === "TICKET_CHANGED" || err.code === "NOT_POSSIBLE") });
    }
    setBusy(false);
  }

  const back = <Button type="button" variant="ghost" size="sm" className="lg:hidden" onClick={onBack}><ArrowLeft aria-hidden />All tickets</Button>;
  if (missing) return <div className="list-card space-y-2 p-4">{back}<EmptyState title="This ticket doesn't exist any more">It is deleted together with its customer.</EmptyState></div>;
  if (!ticket) return error ? <Alert tone="error">{error.text}</Alert> : <div role="status" aria-label="Loading ticket" className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-64" /></div>;

  const seesCustomers = canView(me.permissions, "customers");
  const seesOrders = canView(me.permissions, "orders");
  return (
    <div className="flex flex-col gap-3">
      <div className="list-card flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="min-w-0 flex-1 basis-64">
          {back}
          <h2 className="flex flex-wrap items-center gap-2 break-words text-section">
            {ticket.subject}
            <TicketBadge value={ticket.status} />
            {ticket.status === "open" && ticket.needsReply && <NeedsReplyBadge />}
            {!canEdit && <Badge>View only</Badge>}
          </h2>
          <p className="mt-0.5 text-note text-muted">
            {ticketName(ticket)} · {seesCustomers ? <Link href={`/customers/${ticket.customer.id}`} className="text-primary hover:underline">{ticket.customer.name}</Link> : ticket.customer.name}
            {ticket.order && <> · Order {seesOrders ? <Link href={`/orders/${ticket.order.id}`} className="text-primary hover:underline">#{ticket.order.number}</Link> : `#${ticket.order.number}`}</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary" size="sm"><Link href={`/support/${ticket.id}`}>Open ticket</Link></Button>
          {canEdit && (ticket.status === "open"
            ? <Button type="button" variant="secondary" size="sm" loading={busy} onClick={() => void status("closed")}>Close ticket</Button>
            : <Button type="button" variant="secondary" size="sm" loading={busy} onClick={() => void status("reopened")}>Reopen ticket</Button>)}
        </div>
      </div>
      {error && (
        <Alert tone="error">
          {error.text}
          {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
        </Alert>
      )}
      <Conversation ticket={ticket} canEdit={canEdit} follow onChange={(next) => { show(next); setError(null); }} />
    </div>
  );
}
