"use client";

import { Download, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { Notes } from "@/components/notes";
import { useSession } from "@/components/session-provider";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/form";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { customerError, type Customer, type Tag } from "@/lib/customers";
import { canView } from "@/lib/permissions";
import { cn, formatDateTime } from "@/lib/utils";
import { AddressesEditor, toDraft, type AddressDraft } from "./addresses-editor";
import { CustomerOrdersPanel } from "./customer-orders";
import { TagsField } from "./tags-field";

interface Form {
  name: string;
  email: string;
  phone: string;
  tags: string[];
  addresses: AddressDraft[];
}

const EMPTY: Form = { name: "", email: "", phone: "", tags: [], addresses: [] };
const toForm = (c: Customer): Form => ({ name: c.name, email: c.email ?? "", phone: c.phone ?? "", tags: c.tags, addresses: c.addresses.map(toDraft) });
const toBody = (form: Form) => ({ ...form, addresses: form.addresses.map(({ key: _, ...a }) => a) });

/** Catches what would be confusing to get back from the server. */
function firstProblem(form: Form): string | null {
  if (!form.name.trim()) return "Enter a name.";
  if (!form.email.trim() && !form.phone.trim()) return "Enter an email address or a phone number.";
  for (const [i, a] of form.addresses.entries()) {
    const missing = !a.line1.trim() ? "Enter the street address" : !a.city.trim() ? "Enter the city" : !a.country ? "Choose the country" : null;
    if (missing) return `${missing} of address ${i + 1}, or remove that address.`;
  }
  return null;
}

export function CustomerEditor({ customerId }: { customerId: string | null }) {
  const { me } = useSession();
  const router = useRouter();
  const canEdit = me.permissions.customers === "edit";
  const allowed = customerId ? canView(me.permissions, "customers") : canEdit;

  const [saved, setSaved] = useState<Customer | null>(null);
  const [form, setForm] = useState<Form | null>(customerId ? null : EMPTY);
  const [tags, setTags] = useState<Tag[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload?: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const messages = useRef<HTMLDivElement>(null);

  function show(c: Customer) {
    setSaved(c);
    setForm(toForm(c));
    setDirty(false);
  }

  useEffect(() => {
    if (!allowed) return;
    api<Tag[]>("/customers/tags").then(setTags).catch(() => undefined);
    if (!customerId) return;
    api<Customer>(`/customers/${customerId}`)
      .then(show)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError({ text: customerError(e, "The customer couldn't load. Try again.") })));
    // Arriving from "New customer": the notice was set before the address changed.
    if (sessionStorage.getItem("customers.created") === customerId) {
      sessionStorage.removeItem("customers.created");
      setNotice("Customer added.");
    }
  }, [customerId, allowed]);

  // Closing the tab or reloading with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!allowed) return canView(me.permissions, "customers") ? <NoEdit /> : <ModulePlaceholder moduleKey="customers" />;
  if (missing) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold">This customer doesn&apos;t exist any more</h1>
        <p className="mt-2 text-muted">Someone may have deleted them.</p>
        <Button asChild className="mt-6"><Link href="/customers">Back to customers</Link></Button>
      </div>
    );
  }

  function change(patch: Partial<Form>) {
    setForm((f) => f && { ...f, ...patch });
    setDirty(true);
    setNotice(null);
  }

  function fail(text: string, reload = false) {
    setError({ text, reload });
    messages.current?.scrollIntoView({ block: "center" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setNotice(null);
    setError(null);
    const problem = firstProblem(form);
    if (problem) return fail(problem);
    setBusy(true);
    try {
      if (saved) {
        show(await api<Customer>(`/customers/${saved.id}`, { method: "PUT", json: { ...toBody(form), updatedAt: saved.updatedAt } }));
        setNotice("Customer saved.");
      } else {
        const created = await api<Customer>("/customers", { method: "POST", json: toBody(form) });
        setDirty(false);
        sessionStorage.setItem("customers.created", created.id);
        router.replace(`/customers/${created.id}`);
      }
    } catch (err) {
      fail(customerError(err, "The customer couldn't be saved. Try again."), err instanceof ApiError && err.code === "CUSTOMER_CHANGED");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!saved) return;
    setBusy(true);
    try {
      await api(`/customers/${saved.id}`, { method: "DELETE" });
      setDirty(false);
      router.replace("/customers");
    } catch (err) {
      setBusy(false);
      fail(customerError(err, "The customer couldn't be deleted. Try again."));
    }
  }

  const text = (f: "name" | "email" | "phone") => ({
    id: f,
    value: form?.[f] ?? "",
    autoComplete: "off",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => change({ [f]: e.target.value }),
  });

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <div>
        <BackLink href="/customers">Back to customers</BackLink>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-[28px] font-semibold tracking-[-0.02em]">{saved?.name ?? (customerId ? "Customer" : "New customer")}</h1>
          {!canEdit && <Badge>View only</Badge>}
        </div>
        {saved && <p className="mt-1 text-sm text-muted">Added {formatDateTime(saved.createdAt)}</p>}
      </div>

      <div ref={messages} className="space-y-3 empty:hidden">
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-semibold underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
        {notice && <Alert tone="success">{notice}</Alert>}
      </div>

      {!form ? (
        !error && <Panel><p className="px-5 py-6 text-sm text-muted">Loading customer…</p></Panel>
      ) : (
        <form onSubmit={save} noValidate>
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0 space-y-6">
              <Panel>
                <PanelHeader title="Contact details" description={canEdit && "An email address, a phone number, or both."} />
                <fieldset disabled={!canEdit} className="grid gap-4 p-5 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Field label="Name" htmlFor="name"><Input {...text("name")} maxLength={120} autoFocus={!customerId} /></Field>
                  </div>
                  <Field label="Email" htmlFor="email"><Input {...text("email")} type="email" maxLength={254} /></Field>
                  <Field label="Phone" htmlFor="phone"><Input {...text("phone")} type="tel" maxLength={40} /></Field>
                </fieldset>
              </Panel>

              <AddressesEditor addresses={form.addresses} onChange={(addresses) => change({ addresses })} canEdit={canEdit} />

              {saved && canView(me.permissions, "orders") && <CustomerOrdersPanel customerId={saved.id} canAdd={me.permissions.orders === "edit"} />}

              {saved && <Notes path={`/customers/${saved.id}/notes`} initial={saved.notes} canEdit={canEdit} placeholder="Prefers deliveries after 5 pm" description="Only staff see these, but they are part of the customer's data export." />}
            </div>

            <div className="space-y-6">
              <Panel>
                <PanelHeader title="Tags" />
                <div className="p-5">
                  <TagsField tags={form.tags} used={tags} onChange={(next) => change({ tags: next })} canEdit={canEdit} />
                </div>
              </Panel>

              {saved && canEdit && (
                <Panel>
                  <PanelHeader title="Personal data" description="For when a customer asks for a copy of their data, or to be forgotten (GDPR)." />
                  <div className="space-y-3 p-5 text-sm">
                    {confirmDelete ? (
                      <>
                        <p><strong className="font-semibold">Delete {saved.name}?</strong> Their contact details, addresses, tags and notes are erased. Their orders stay for your accounts, without their name or contact details. This can&apos;t be undone.</p>
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" variant="danger" size="sm" loading={busy} onClick={remove}>Delete customer</Button>
                          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmDelete(false)}>Keep them</Button>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" size="sm" asChild><a href={`/api/customers/${saved.id}/export`} download><Download aria-hidden />Export data</a></Button>
                        <Button type="button" variant="danger" size="sm" onClick={() => setConfirmDelete(true)}><Trash2 aria-hidden />Delete customer</Button>
                      </div>
                    )}
                  </div>
                </Panel>
              )}
            </div>
          </div>

          {canEdit && (
            <div
              className={cn(
                "mt-6 flex items-center gap-3 rounded-[var(--radius-panel)] border border-line bg-surface px-4 py-3",
                dirty && "sticky bottom-4 z-20 shadow-[0_8px_24px_-12px_rgba(22,32,42,0.35)]",
              )}
            >
              <p className="min-w-0 truncate text-sm text-muted">{dirty ? "Unsaved changes" : saved ? `Last saved ${formatDateTime(saved.updatedAt)}` : ""}</p>
              <div className="ml-auto flex shrink-0 gap-2">
                {dirty && saved && <Button type="button" variant="ghost" disabled={busy} onClick={() => { show(saved); setError(null); }}>Discard</Button>}
                <Button type="submit" loading={busy} disabled={!dirty}>{saved ? "Save changes" : "Add customer"}</Button>
              </div>
            </div>
          )}
        </form>
      )}
    </div>
  );
}

function NoEdit() {
  return (
    <div className="mx-auto max-w-xl py-16 text-center">
      <h1 className="text-xl font-semibold">You can&apos;t add customers</h1>
      <p className="mt-2 text-muted">Your role can look at customers but not change them. Ask the store owner if you need to.</p>
      <Button asChild className="mt-6"><Link href="/customers">Back to customers</Link></Button>
    </div>
  );
}
