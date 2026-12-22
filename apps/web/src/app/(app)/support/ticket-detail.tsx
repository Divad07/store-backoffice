"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Activity, type ActivityEvent } from "@/components/activity";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/feedback";
import { Alert } from "@/components/ui/form";
import { PageHeader, PageMessage, RecordSkeleton } from "@/components/ui/page";
import { Badge, Rail, RailSection } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { orderError } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { RETURN_STATUSES } from "@/lib/returns";
import { ticketName, type Ticket } from "@/lib/tickets";
import { formatPlaced } from "@/lib/utils";
import { Conversation } from "./conversation";
import { OrderField, problemsOf, TicketFields, type TicketDraft, type TicketProblems } from "./ticket-fields";
import { NeedsReplyBadge, TicketBadge } from "./ticket-list";

const link = "text-primary underline hover:text-primary-strong";

/** One ticket: what was asked, the conversation since, what staff did about it, and who to answer. */
export function TicketDetail({ ticketId }: { ticketId: string }) {
  const { me } = useSession();
  const toast = useToast();
  const allowed = canView(me.permissions, "support");
  const canEdit = me.permissions.support === "edit";
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<{ text: string; reload: boolean } | null>(null);

  useEffect(() => {
    if (!allowed) return;
    api<Ticket>(`/support/tickets/${ticketId}`)
      .then(setTicket)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError({ text: orderError(e, "The ticket couldn't load. Try again."), reload: true })));
  }, [ticketId, allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="support" />;
  if (missing) return <PageMessage title="This ticket doesn't exist any more" href="/support" link="Back to support">It is deleted together with its customer.</PageMessage>;

  /** Every change goes through here; `done` is what the toast says. */
  async function save(path: string, method: "POST" | "PUT", body: object, done: string) {
    if (!ticket) return;
    setBusy(true);
    setError(null);
    try {
      setTicket(await api<Ticket>(`/support/tickets/${ticket.id}${path}`, { method, json: { ...body, updatedAt: ticket.updatedAt } }));
      setEditing(false);
      toast(done);
    } catch (err) {
      setError({ text: orderError(err, "That didn't work. Try again."), reload: err instanceof ApiError && (err.code === "TICKET_CHANGED" || err.code === "NOT_POSSIBLE") });
    }
    setBusy(false);
  }

  // An open dialog shows the message itself: the page is behind it.
  const problem = error && (
    <Alert tone="error">
      {error.text}
      {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
    </Alert>
  );

  // Oldest first, like every list of events.
  const events: ActivityEvent[] = ticket ? [
    { at: ticket.createdAt, label: `${ticket.createdBy ?? "Former staff"} opened this ticket` },
    ...(ticket.closedAt ? [{ at: ticket.closedAt, label: "Ticket closed" }] : []),
  ] : [];
  const customer = ticket?.customer;

  return (
    <>
      <PageHeader
        title={ticket?.subject ?? "Ticket"}
        badges={ticket && <><TicketBadge value={ticket.status} />{ticket.status === "open" && ticket.needsReply && <NeedsReplyBadge />}{!canEdit && <Badge>View only</Badge>}</>}
        description={ticket && `${ticketName(ticket)}, ${formatPlaced(ticket.createdAt)}`}
        actions={ticket && canEdit && (
          <>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => { setError(null); setEditing(true); }}>Edit</Button>
            {ticket.status === "open"
              ? <Button type="button" disabled={busy} loading={busy && !editing} onClick={() => void save("/closed", "POST", {}, "Ticket closed.")}>Close ticket</Button>
              : <Button type="button" variant="secondary" disabled={busy} loading={busy && !editing} onClick={() => void save("/reopened", "POST", {}, "Ticket reopened.")}>Reopen ticket</Button>}
          </>
        )}
      />

      {!editing && problem}

      {!ticket || !customer ? (
        !error && <RecordSkeleton label="Loading ticket" />
      ) : (
        <div className="record-grid">
          <div className="flex min-w-0 flex-col gap-4">
            <Conversation ticket={ticket} canEdit={canEdit} onChange={(next) => { setTicket(next); setError(null); }} />
            <Activity path={`/support/tickets/${ticket.id}/notes`} initial={ticket.notes} events={events} canEdit={canEdit} />
          </div>

          <Rail>
            <RailSection title="Customer">
              <div className="space-y-0.5 break-words">
                <p>{canView(me.permissions, "customers") ? <Link href={`/customers/${customer.id}`} className={link}>{customer.name}</Link> : customer.name}</p>
                <h3 className="pb-0.5 pt-2.5 text-sm font-semibold">Contact information</h3>
                {customer.email && <p><a href={`mailto:${customer.email}?subject=${encodeURIComponent(ticket.subject)}`} className={link}>{customer.email}</a></p>}
                {customer.phone && <p><a href={`tel:${customer.phone}`} className="hover:underline">{customer.phone}</a></p>}
              </div>
            </RailSection>
            <RailSection title="Order">
              {!ticket.order ? <p className="text-muted">Not about an order.</p>
                : canView(me.permissions, "orders") ? <Link href={`/orders/${ticket.order.id}`} className={link}>#{ticket.order.number}</Link>
                : <p>#{ticket.order.number}</p>}
            </RailSection>
            {(ticket.returns.length > 0 || (canEdit && ticket.order && canView(me.permissions, "orders"))) && (
              <RailSection title="Returns" action={canEdit && ticket.order && canView(me.permissions, "orders") && <Button asChild variant="plain"><Link href={`/support/returns/new?order=${ticket.order.id}&ticket=${ticket.id}`}>Start a return</Link></Button>}>
                {ticket.returns.length ? (
                  <ul className="space-y-1.5">
                    {ticket.returns.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2">
                        <Link href={`/support/returns/${r.id}`} className={link}>RMA-{r.number}</Link>
                        <Badge tone={RETURN_STATUSES[r.status].tone} dot>{RETURN_STATUSES[r.status].label}</Badge>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-muted">No returns from this ticket.</p>}
              </RailSection>
            )}
          </Rail>
        </div>
      )}

      {ticket && editing && <EditDialog ticket={ticket} busy={busy} problem={problem} onSave={(draft) => void save("", "PUT", draft, "Ticket saved.")} onClose={() => { if (!busy) { setEditing(false); setError(null); } }} />}
    </>
  );
}

function EditDialog({ ticket, busy, problem, onSave, onClose }: { ticket: Ticket; busy: boolean; problem: React.ReactNode; onSave: (draft: TicketDraft) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<TicketDraft>({ subject: ticket.subject, message: ticket.message, orderId: ticket.order?.id ?? "" });
  const [problems, setProblems] = useState<TicketProblems>({});

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const missing = problemsOf(draft);
    setProblems(missing);
    if (!Object.keys(missing).length) onSave(draft);
  }

  return (
    <Dialog
      title="Edit ticket"
      size="md"
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="ticket-edit" loading={busy}>Save</Button>
        </>
      }
    >
      <form id="ticket-edit" className="space-y-4" onSubmit={submit} noValidate>
        {problem}
        <TicketFields draft={draft} problems={problems} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} />
        <OrderField customerId={ticket.customer.id} value={draft.orderId} current={ticket.order} onChange={(orderId) => setDraft((d) => ({ ...d, orderId }))} />
      </form>
    </Dialog>
  );
}
