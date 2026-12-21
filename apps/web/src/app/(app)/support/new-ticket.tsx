"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/form";
import { PageHeader, PageMessage } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import type { CustomerPage, CustomerSummary } from "@/lib/customers";
import { orderError } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import type { Ticket } from "@/lib/tickets";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { useResults } from "../orders/order-form";
import { OrderField, problemsOf, TicketFields, type TicketDraft, type TicketProblems } from "./ticket-fields";

export function NewTicket() {
  const { me } = useSession();
  const router = useRouter();
  const canEdit = me.permissions.support === "edit";
  const seesCustomers = canView(me.permissions, "customers");
  const [draft, setDraft] = useState<TicketDraft>({ subject: "", message: "", orderId: "" });
  const [customer, setCustomer] = useState<Pick<CustomerSummary, "id" | "name" | "email" | "phone"> | null>(null);
  const [query, setQuery] = useState("");
  const [problems, setProblems] = useState<TicketProblems>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const found = useResults<CustomerPage>(canEdit && seesCustomers && query.trim() ? `/customers?pageSize=5&q=${encodeURIComponent(query.trim())}` : null);
  useUnsavedWarning(Boolean(draft.subject || draft.message || customer) && !busy);

  if (!canView(me.permissions, "support")) return <ModulePlaceholder moduleKey="support" />;
  if (!canEdit || !seesCustomers) {
    return (
      <PageMessage title="You can't add tickets" href="/support" link="Back to support">
        {canEdit ? "A ticket belongs to a customer, and your role can't see customers." : "Your role can look at tickets but not change them."} Ask the store owner if you need to.
      </PageMessage>
    );
  }

  const change = (patch: Partial<TicketDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setProblems((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !(k in patch))));
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const missing: TicketProblems = { ...problemsOf(draft), ...(!customer && { customer: "Choose a customer" }) };
    setProblems(missing);
    setError(null);
    if (Object.keys(missing).length || !customer) {
      form.current?.querySelector<HTMLElement>(missing.subject ? "#subject" : missing.message ? "#message" : "#customer")?.focus();
      return;
    }
    setBusy(true);
    try {
      const ticket = await api<Ticket>("/support/tickets", { method: "POST", json: { ...draft, customerId: customer.id } });
      router.replace(`/support/${ticket.id}`);
    } catch (err) {
      setBusy(false);
      setError(orderError(err, "The ticket couldn't be saved. Try again."));
    }
  }

  return (
    <>
      <PageHeader title="New ticket" description="For a question that came in by phone, email, message or in person." />
      {error && <Alert tone="error">{error}</Alert>}
      <form ref={form} onSubmit={save} noValidate className="record-grid">
        <Panel>
          <PanelHeader title="Question" />
          <div className="space-y-4 p-4 pt-3">
            <TicketFields draft={draft} problems={problems} onChange={change} />
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="Customer" />
          <div className="space-y-4 p-4 pt-3">
            {customer ? (
              <div className="flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0 break-words">
                  <p className="font-medium">{customer.name}</p>
                  <p className="text-muted">{[customer.email, customer.phone].filter(Boolean).join(", ")}</p>
                </div>
                <Button type="button" variant="plain" onClick={() => { setCustomer(null); change({ orderId: "" }); }}>Change</Button>
              </div>
            ) : (
              <div className="space-y-2">
                <Field label="Customer" htmlFor="customer" required error={problems.customer}>
                  <Input
                    id="customer"
                    type="search"
                    autoComplete="off"
                    placeholder="Name, email or phone"
                    value={query}
                    aria-invalid={Boolean(problems.customer)}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                  />
                </Field>
                {found.error && <Alert tone="error">{found.error}</Alert>}
                {found.results?.items.length === 0 && <p className="text-sm text-muted">No customers match. Add them under Customers first.</p>}
                {found.results && found.results.items.length > 0 && (
                  <ul className="divide-y divide-line-soft rounded-control border border-line">
                    {found.results.items.map((c) => (
                      <li key={c.id}>
                        <button type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-sunken" onClick={() => { setCustomer(c); setQuery(""); setProblems(({ customer: _, ...rest }) => rest); }}>
                          <span className="block truncate font-medium">{c.name}</span>
                          <span className="block truncate text-note text-muted">{[c.email, c.phone].filter(Boolean).join(", ")}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <OrderField customerId={customer?.id ?? null} value={draft.orderId} onChange={(orderId) => change({ orderId })} />
            <Button type="submit" loading={busy} className="w-full">Create ticket</Button>
          </div>
        </Panel>
      </form>
    </>
  );
}
