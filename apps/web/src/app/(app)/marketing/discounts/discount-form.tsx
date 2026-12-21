"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input } from "@/components/ui/form";
import { PageHeader, PageMessage, RecordSkeleton, Segmented } from "@/components/ui/page";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { discountError, DISCOUNT_STATES, type Discount, type DiscountType } from "@/lib/discounts";
import { canView } from "@/lib/permissions";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { toLocal } from "@/lib/utils";

const LIST = "/marketing/discounts";

interface Form { code: string; type: DiscountType; value: string; minSubtotal: string; usageLimit: string; startsAt: string | null; endsAt: string | null; active: boolean }
const NEW: Form = { code: "", type: "PERCENT", value: "", minSubtotal: "", usageLimit: "", startsAt: null, endsAt: null, active: true };

export function NewDiscount() {
  const { me } = useSession();
  if (!canView(me.permissions, "marketing")) return <ModulePlaceholder moduleKey="marketing" />;
  if (me.permissions.marketing !== "edit") return <ViewOnly />;
  return <DiscountForm />;
}

export function EditDiscount({ id }: { id: string }) {
  const { me } = useSession();
  const canEdit = me.permissions.marketing === "edit";
  const [discount, setDiscount] = useState<Discount | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!canEdit) return;
    api<Discount>(`${LIST}/${id}`)
      .then(setDiscount)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError(discountError(e, "The discount couldn't load. Try again."))));
  }, [id, canEdit]);

  if (!canView(me.permissions, "marketing")) return <ModulePlaceholder moduleKey="marketing" />;
  if (!canEdit) return <ViewOnly />;
  if (missing) return <PageMessage title="This discount doesn't exist any more" href={LIST} link="Back to discounts" />;
  if (discount) return <DiscountForm discount={discount} />;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Discount" />
      {error ? <Alert tone="error">{error}</Alert> : <RecordSkeleton label="Loading discount" />}
    </div>
  );
}

const ViewOnly = () => <PageMessage title="You can't change discounts" href={LIST} link="Back to discounts">Your role can look at marketing but not change it. Ask the store owner if you need to.</PageMessage>;

/** Adds a discount code, or edits the one given. */
function DiscountForm({ discount }: { discount?: Discount }) {
  const router = useRouter();
  const toast = useToast();
  const { me } = useSession();
  const confirm = useConfirm();
  const [form, setForm] = useState<Form>(() => {
    if (!discount) return NEW;
    const { code, type, value, minSubtotal, usageLimit, startsAt, endsAt, active } = discount;
    return { code, type, value, minSubtotal: minSubtotal ?? "", usageLimit: usageLimit === null ? "" : String(usageLimit), startsAt, endsAt, active };
  });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState<{ text: string; reload?: boolean } | null>(null);
  const messages = useRef<HTMLDivElement>(null);
  useUnsavedWarning(dirty);

  function change(patch: Partial<Form>) {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  }

  function fail(err: unknown, fallback: string) {
    setError({ text: discountError(err, fallback), reload: err instanceof ApiError && err.code === "DISCOUNT_CHANGED" });
    messages.current?.scrollIntoView({ block: "center" });
    setBusy(null);
  }

  async function cancel() {
    if (dirty && !(await confirm({ title: "Discard your changes?", text: "What you typed isn't saved yet.", confirm: "Discard", cancel: "Keep editing", danger: true }))) return;
    router.push(LIST);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy("save");
    try {
      if (discount) await api(`${LIST}/${discount.id}`, { method: "PUT", json: { ...form, updatedAt: discount.updatedAt } });
      else await api(LIST, { method: "POST", json: form });
      toast(discount ? "Discount saved." : "Discount added.");
      router.push(LIST);
    } catch (err) {
      fail(err, "The discount couldn't be saved. Try again.");
    }
  }

  async function remove() {
    if (!discount || !(await confirm({ title: `Delete ${discount.code}?`, text: "The code stops working. Orders that used it keep their discount. This can't be undone.", confirm: "Delete discount", danger: true }))) return;
    setError(null);
    setBusy("delete");
    try {
      await api(`${LIST}/${discount.id}`, { method: "DELETE" });
      toast("Discount deleted.");
      router.replace(LIST);
    } catch (err) {
      fail(err, "The discount couldn't be deleted. Try again.");
    }
  }

  const input = (f: "code" | "value" | "minSubtotal" | "usageLimit") => ({
    id: f,
    value: form[f],
    autoComplete: "off",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => change({ [f]: f === "code" ? e.target.value.toUpperCase() : e.target.value }),
  });
  const time = (f: "startsAt" | "endsAt") => ({
    id: f,
    type: "datetime-local",
    max: "9999-12-31T23:59",
    value: toLocal(form[f]),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => change({ [f]: e.target.value ? new Date(e.target.value).toISOString() : null }),
  });
  const types = [{ value: "PERCENT", label: "Percentage" }, { value: "AMOUNT", label: `Amount (${me.currency})` }] as const;
  // The amounts of a code saved before the store changed its currency.
  const oldCurrency = discount && discount.currency !== me.currency && (discount.type === "AMOUNT" || discount.minSubtotal) ? discount.currency : null;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={discount?.code ?? "New discount"}
        badges={discount && <Badge dot tone={DISCOUNT_STATES[discount.state].tone}>{DISCOUNT_STATES[discount.state].label}</Badge>}
        description={discount ? `Used on ${discount.used.toLocaleString("en")} ${discount.used === 1 ? "order" : "orders"}. Changes count for new orders only.` : "A code customers mention for money off their order."}
        actions={discount && <Button type="button" variant="danger" loading={busy === "delete"} disabled={busy !== null} onClick={remove}>Delete</Button>}
      />
      <div ref={messages} className="empty:hidden">
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
      </div>
      {oldCurrency && <Alert tone="warning">The amounts of this code are in {oldCurrency}, so it can&apos;t be used now. Enter them in {me.currency} and save.</Alert>}

      <form onSubmit={save} noValidate className="flex flex-col gap-4">
        <Panel>
          <PanelHeader title="Code and discount" />
          <div className="space-y-4 p-4 pt-3">
            <Field label="Code" htmlFor="code" required hint="Customers mention it when they order, for example SUMMER10."><Input {...input("code")} maxLength={20} autoFocus={!discount} /></Field>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="text-note font-medium">Discount</span><Segmented label="Kind of discount" options={types} value={form.type} onChange={(type) => { if (type !== form.type) change({ type, value: "" }); }} /></div>
            <Field label={form.type === "PERCENT" ? "Percentage off" : `Amount off (${me.currency})`} htmlFor="value" required hint="Taken off the products, not the shipping."><Input {...input("value")} inputMode="decimal" maxLength={13} /></Field>
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Limits" />
          <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
            <Field label={`Minimum order (${me.currency})`} htmlFor="minSubtotal" optional hint="What the products cost at least."><Input {...input("minSubtotal")} inputMode="decimal" maxLength={13} /></Field>
            <Field label="Usage limit" htmlFor="usageLimit" optional hint="How many orders can use it in all."><Input {...input("usageLimit")} inputMode="numeric" maxLength={7} /></Field>
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="When it works" description={`Your local time (${Intl.DateTimeFormat().resolvedOptions().timeZone}).`} />
          <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
            <Field label="Starts" htmlFor="startsAt" optional hint="Empty = straight away."><Input {...time("startsAt")} /></Field>
            <Field label="Ends" htmlFor="endsAt" optional hint="Empty = until you pause it."><Input {...time("endsAt")} /></Field>
            {discount && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={form.active} onChange={(e) => change({ active: e.target.checked })} />The code can be used on new orders</label>}
          </div>
        </Panel>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy !== null} onClick={cancel}>Cancel</Button>
          <Button type="submit" loading={busy === "save"} disabled={!dirty || busy !== null}>{discount ? "Save changes" : "Add discount"}</Button>
        </div>
      </form>
    </div>
  );
}
