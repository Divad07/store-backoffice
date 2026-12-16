"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/feedback";
import { Alert, Field, Input } from "@/components/ui/form";
import { affiliateError, type Affiliate } from "@/lib/affiliates";
import { api, ApiError } from "@/lib/api";
import { useUnsavedWarning } from "@/lib/use-unsaved";

const NEW = { name: "", email: "", code: "", commissionRate: "10", discountRate: "0", active: true };

/** Adds an affiliate, or edits the one given. */
export function AffiliateDialog({ affiliate, onSaved, onClose }: { affiliate?: Affiliate; onSaved: (affiliate: Affiliate) => void; onClose: () => void }) {
  const confirm = useConfirm();
  const [form, setForm] = useState(() => {
    if (!affiliate) return NEW;
    const { name, email, code, commissionRate, discountRate, active } = affiliate;
    return { name, email, code, commissionRate, discountRate, active };
  });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload?: boolean } | null>(null);
  const messages = useRef<HTMLDivElement>(null);
  useUnsavedWarning(dirty);

  function change(patch: Partial<typeof form>) {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  }

  async function close() {
    if (busy) return;
    if (dirty && !(await confirm({ title: "Discard your changes?", text: "What you typed isn't saved yet.", confirm: "Discard", cancel: "Keep editing", danger: true }))) return;
    onClose();
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      onSaved(
        affiliate
          ? await api<Affiliate>(`/marketing/affiliates/${affiliate.id}`, { method: "PUT", json: { ...form, updatedAt: affiliate.updatedAt } })
          : await api<Affiliate>("/marketing/affiliates", { method: "POST", json: form }),
      );
    } catch (err) {
      setError({ text: affiliateError(err, "The affiliate couldn't be saved. Try again."), reload: err instanceof ApiError && err.code === "AFFILIATE_CHANGED" });
      messages.current?.scrollIntoView({ block: "center" });
      setBusy(false);
    }
  }

  const input = (f: "name" | "email" | "code" | "commissionRate" | "discountRate") => ({
    id: f,
    value: form[f],
    autoComplete: "off",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => change({ [f]: f === "code" ? e.target.value.toUpperCase() : e.target.value }),
  });

  return (
    <Dialog
      side
      title={affiliate ? "Edit affiliate" : "New affiliate"}
      onClose={close}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancel</Button>
          <Button type="submit" form="affiliate-form" loading={busy} disabled={!dirty}>{affiliate ? "Save changes" : "Add affiliate"}</Button>
        </>
      }
    >
      <form id="affiliate-form" onSubmit={save} noValidate className="space-y-4">
        <div ref={messages} className="empty:hidden">
          {error && (
            <Alert tone="error">
              {error.text}
              {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
            </Alert>
          )}
        </div>
        <Field label="Name" htmlFor="name" required><Input {...input("name")} maxLength={120} /></Field>
        <Field label="Email" htmlFor="email" required hint="For their welcome, sale and payout emails, if those are switched on."><Input {...input("email")} type="email" maxLength={254} /></Field>
        <Field label="Code" htmlFor="code" required hint="Customers mention it when they order, for example MARIA10."><Input {...input("code")} maxLength={20} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Commission (%)" htmlFor="commissionRate" required hint="Of the products after discount, without shipping."><Input {...input("commissionRate")} inputMode="decimal" maxLength={6} /></Field>
          <Field label="Customer discount (%)" htmlFor="discountRate" hint="Taken off the products. 0 = no discount."><Input {...input("discountRate")} inputMode="decimal" maxLength={6} /></Field>
        </div>
        {affiliate && (
          <>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={(e) => change({ active: e.target.checked })} />The code can be used on new orders</label>
            <p className="text-note text-muted">A new commission or discount counts for new orders only.</p>
          </>
        )}
      </form>
    </Dialog>
  );
}
