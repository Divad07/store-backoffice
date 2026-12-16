"use client";

import { MoreHorizontal, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input } from "@/components/ui/form";
import { Menu, MenuItem } from "@/components/ui/menu";
import { PageHeader, PageMessage, RecordSkeleton } from "@/components/ui/page";
import { Badge, Panel, PanelHeader, Rail, RailSection } from "@/components/ui/panel";
import { affiliateError, SALE_STATUSES, type Affiliate, type Balance } from "@/lib/affiliates";
import { api, ApiError } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { canView } from "@/lib/permissions";
import { formatDate } from "@/lib/utils";
import { Figure } from "../marketing-heading";
import { AffiliateDialog } from "./affiliate-dialog";

export function AffiliateView({ id }: { id: string }) {
  const { me } = useSession();
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const allowed = canView(me.permissions, "marketing");
  const canEdit = me.permissions.marketing === "edit";
  const path = `/marketing/affiliates/${id}`;
  const [affiliate, setAffiliate] = useState<Affiliate | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState<Balance | null>(null);

  useEffect(() => {
    if (!allowed) return;
    api<Affiliate>(path)
      .then(setAffiliate)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError(affiliateError(e, "The affiliate couldn't load. Try again."))));
  }, [path, allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="marketing" />;
  if (missing) return <PageMessage title="This affiliate doesn't exist any more" href="/marketing/affiliates" link="Back to affiliates" />;

  async function remove() {
    if (!affiliate || !(await confirm({ title: `Delete ${affiliate.name}?`, text: "Their name, email address and code are erased. Their orders and payouts stay for your accounts. This can't be undone.", confirm: "Delete affiliate", danger: true }))) return;
    setError(null);
    try {
      await api(path, { method: "DELETE" });
      toast("Affiliate deleted.");
      router.replace("/marketing/affiliates");
    } catch (err) {
      setError(affiliateError(err, "The affiliate couldn't be deleted. Try again."));
    }
  }

  const seesOrders = canView(me.permissions, "orders");
  // A button for each currency that has something to pay; nearly always one.
  const payable = affiliate?.balances.filter((b) => Number(b.due) > 0) ?? [];

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <PageHeader
        title={affiliate?.name ?? "Affiliate"}
        badges={affiliate && <><Badge dot tone={affiliate.active ? "good" : "neutral"}>{affiliate.active ? "Active" : "Paused"}</Badge>{!canEdit && <Badge>View only</Badge>}</>}
        description={affiliate && `Added ${formatDate(affiliate.createdAt)}`}
        actions={affiliate && canEdit && (
          <>
            <Button type="button" variant="secondary" onClick={() => setEditing(true)}>Edit</Button>
            {payable.map((b) => <Button key={b.currency} type="button" onClick={() => setPaying(b)}>Pay {formatPrice(b.due, b.currency)}</Button>)}
            <Menu trigger={<Button type="button" variant="secondary" size="icon" className="size-9" aria-label="More actions"><MoreHorizontal aria-hidden /></Button>}>
              <MenuItem danger onSelect={remove}><Trash2 aria-hidden />Delete affiliate</MenuItem>
            </Menu>
          </>
        )}
      />
      {error && <Alert tone="error">{error}</Alert>}

      {!affiliate ? !error && <RecordSkeleton label="Loading affiliate" /> : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-6">
            {affiliate.balances.map((b) => (
              <Panel key={b.currency}>
                {affiliate.balances.length > 1 && <PanelHeader title={`In ${b.currency}`} />}
                <dl className="grid grid-cols-2 xl:grid-cols-4 xl:divide-x xl:divide-line">
                  <Figure label="Revenue" value={formatPrice(b.revenue, b.currency)} note={`${b.orders.toLocaleString("en")} ${b.orders === 1 ? "order" : "orders"}`} />
                  <Figure label="To pay" value={formatPrice(b.due, b.currency)} note={Number(b.due) < 0 ? "Refunded after a payout. It comes off the next one" : "Approved commission"} />
                  <Figure label="Pending" value={formatPrice(b.pending, b.currency)} note={`Until paid and ${affiliate.returnDays} days after delivery`} />
                  <Figure label="Paid" value={formatPrice(b.paid, b.currency)} note="All payouts so far" />
                </dl>
              </Panel>
            ))}

            <Panel className="overflow-x-auto">
              <PanelHeader title="Orders with their code" description={affiliate.sales.length === 50 ? "The latest 50." : undefined} />
              {!affiliate.sales.length ? <p className="p-5 pt-2 text-sm text-muted">None yet. Staff enter the code {affiliate.code} when they take an order.</p> : (
                <table className="mt-2 w-full min-w-[520px] text-sm">
                  <thead className="border-y border-line-soft bg-canvas text-xs text-muted">
                    <tr>
                      <th scope="col" className="h-8 px-5 text-left font-medium">Order</th>
                      <th scope="col" className="px-3 text-left font-medium">Date</th>
                      <th scope="col" className="px-3 text-right font-medium">Products</th>
                      <th scope="col" className="px-3 text-right font-medium">Commission</th>
                      <th scope="col" className="px-5 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {affiliate.sales.map((s) => (
                      <tr key={s.orderId}>
                        <td className="px-5 py-2.5 font-medium">{seesOrders ? <Link href={`/orders/${s.orderId}`} className="text-primary hover:underline">#{s.number}</Link> : `#${s.number}`}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-ink-soft">{formatDate(s.createdAt)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{formatPrice(s.base, s.currency)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums"><span className="font-medium">{formatPrice(s.commission, s.currency)}</span> <span className="text-note text-muted">({s.rate}%)</span></td>
                        <td className="px-5 py-2.5"><Badge dot tone={SALE_STATUSES[s.status].tone}>{SALE_STATUSES[s.status].label}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            <Panel>
              <PanelHeader title="Payouts" description={affiliate.payouts.length === 50 ? "The latest 50." : undefined} />
              {!affiliate.payouts.length ? <p className="p-5 pt-2 text-sm text-muted">Nothing paid yet.</p> : (
                <ul className="mt-3 divide-y divide-line-soft border-t border-line">
                  {affiliate.payouts.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-5 py-2.5 text-sm">
                      <span className="min-w-0 break-words">
                        {p.method ?? "Paid"}
                        <span className="block text-note text-muted">{[formatDate(p.createdAt), p.by && `by ${p.by}`, p.note].filter(Boolean).join(", ")}</span>
                      </span>
                      <span className="font-medium tabular-nums">{formatPrice(p.amount, p.currency)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <Rail>
            <RailSection title="Details">
              <dl className="space-y-2 break-words">
                <div><dt className="text-note text-muted">Code</dt><dd className="font-medium">{affiliate.code}</dd></div>
                <div><dt className="text-note text-muted">Email</dt><dd><a href={`mailto:${affiliate.email}`} className="hover:underline">{affiliate.email}</a></dd></div>
                <div><dt className="text-note text-muted">Commission</dt><dd>{affiliate.commissionRate}%</dd></div>
                <div><dt className="text-note text-muted">Customer discount</dt><dd>{Number(affiliate.discountRate) ? `${affiliate.discountRate}%` : "None"}</dd></div>
              </dl>
            </RailSection>
            <RailSection title="How commission works">
              <p className="text-note text-muted">
                It is counted over the products after discount, without shipping. It can be paid once the order is paid and was delivered {affiliate.returnDays} days ago. Refunds lower it, and a cancelled or returned order earns nothing.
              </p>
            </RailSection>
          </Rail>
        </div>
      )}

      {affiliate && editing && <AffiliateDialog affiliate={affiliate} onClose={() => setEditing(false)} onSaved={(a) => { setAffiliate(a); setEditing(false); toast("Changes saved."); }} />}
      {affiliate && paying && <PayDialog affiliate={affiliate} balance={paying} onClose={() => setPaying(null)} onPaid={(a) => { setAffiliate(a); setPaying(null); toast("Payout recorded."); }} />}
    </div>
  );
}

function PayDialog({ affiliate, balance, onPaid, onClose }: { affiliate: Affiliate; balance: Balance; onPaid: (affiliate: Affiliate) => void; onClose: () => void }) {
  const [method, setMethod] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload: boolean } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onPaid(await api<Affiliate>(`/marketing/affiliates/${affiliate.id}/payouts`, { method: "POST", json: { currency: balance.currency, amount: balance.due, method, note } }));
    } catch (err) {
      setError({ text: affiliateError(err, "The payout couldn't be recorded. Try again."), reload: err instanceof ApiError && err.code === "BALANCE_CHANGED" });
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={`Record a payout of ${formatPrice(balance.due, balance.currency)}`}
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="payout-form" loading={busy}>Record payout</Button>
        </>
      }
    >
      <form id="payout-form" onSubmit={save} noValidate className="space-y-4">
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
        <Alert tone="warning">This only records the payout. Send the money to {affiliate.name} yourself.</Alert>
        <Field label="Payment method" htmlFor="method" optional hint="For example bank transfer. It can be in their email."><Input id="method" value={method} maxLength={60} autoComplete="off" onChange={(e) => setMethod(e.target.value)} /></Field>
        <Field label="Note" htmlFor="note" optional hint="For staff only, such as a reference number."><Input id="note" value={note} maxLength={500} autoComplete="off" onChange={(e) => setNote(e.target.value)} /></Field>
      </form>
    </Dialog>
  );
}
