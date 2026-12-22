"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { PageHeader, PageMessage } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/catalog";
import { discountValue } from "@/lib/discounts";
import type { Customer, CustomerPage, CustomerSummary } from "@/lib/customers";
import { CHANNELS, orderError, type AffiliateCode, type Channel, type DiscountCode, type Order, type OrderProduct } from "@/lib/orders";
import { canView } from "@/lib/permissions";
import { costOf, isFree, type ShippingRate } from "@/lib/shipping";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { cn } from "@/lib/utils";
import { AddressFields, emptyAddress, toDraft, toJson, type AddressDraft } from "../customers/addresses-editor";

interface Line extends OrderProduct { quantity: string }

export const nameOf = (p: Pick<OrderProduct, "title" | "optionValues">) => [p.title, p.optionValues.join(" / ")].filter(Boolean).join(", ");
/** Reads an amount being typed; null if it isn't a number yet. */
export const amount = (text: string) => (text.trim() === "" ? 0 : /^\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : null);

/** A percentage of an amount, rounded to the currency's smallest coin the way the API does it. */
function percentOf(value: number, rate: string, currency: string): number {
  const unit = 10 ** (new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2);
  return Math.round((Math.round(value * unit) * Math.round(Number(rate) * 100)) / 10_000) / unit;
}

/** Search as you type; only the answer to the latest text is kept. */
export function useResults<T>(path: string | null): { results: T | null; error: string | null } {
  const [state, setState] = useState<{ results: T | null; error: string | null }>({ results: null, error: null });
  useEffect(() => {
    if (!path) return setState({ results: null, error: null });
    let current = true;
    const timer = setTimeout(() => {
      api<T>(path)
        .then((results) => { if (current) setState({ results, error: null }); })
        .catch((e) => { if (current) setState({ results: null, error: orderError(e, "The search didn't work. Try again.") }); });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [path]);
  return state;
}

export function OrderForm() {
  const { me } = useSession();
  const router = useRouter();
  const fromCustomer = useSearchParams().get("customer");
  const canEdit = me.permissions.orders === "edit";
  const seesCustomers = canView(me.permissions, "customers");

  const [customerId, setCustomerId] = useState<string | null>(null);
  const [contact, setContact] = useState({ name: "", email: "", phone: "" });
  const [deliver, setDeliver] = useState(true);
  const [channel, setChannel] = useState<Channel>("online_store");
  /** Settings → Checkout: what this store asks for on every order. */
  const [rules, setRules] = useState({ requireEmail: false, requirePhone: false });
  const [address, setAddress] = useState(emptyAddress);
  /** Null = same as the shipping address. */
  const [billing, setBilling] = useState<AddressDraft | null>(null);
  const [shippingMethod, setShippingMethod] = useState("");
  const [rates, setRates] = useState<ShippingRate[]>([]);
  /** The rate that filled in the method and cost; "" once they are typed by hand. */
  const [rateId, setRateId] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [shippingCost, setShippingCost] = useState("");
  const [discount, setDiscount] = useState("");
  const [affiliate, setAffiliate] = useState<AffiliateCode | null>(null);
  const [affiliateText, setAffiliateText] = useState("");
  const [coupon, setCoupon] = useState<DiscountCode | null>(null);
  const [couponText, setCouponText] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [productQuery, setProductQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messages = useRef<HTMLDivElement>(null);

  const customers = useResults<CustomerPage>(seesCustomers && customerQuery.trim() ? `/customers?pageSize=5&q=${encodeURIComponent(customerQuery.trim())}` : null);
  const products = useResults<OrderProduct[]>(canEdit ? `/orders/products?q=${encodeURIComponent(productQuery.trim())}` : null);

  // Settings → Checkout: the channel a new order starts on, and the details the store asks for. Until it answers, nothing more than usual.
  useEffect(() => {
    if (!canEdit) return;
    api<{ defaultChannel: Channel; requireEmail: boolean; requirePhone: boolean }>("/store-settings/order-options")
      .then((o) => { setChannel((c) => (c === "online_store" ? o.defaultChannel : c)); setRules({ requireEmail: o.requireEmail, requirePhone: o.requirePhone }); })
      .catch(() => {});
  }, [canEdit]);

  // The rates from Settings → Shipping. Without any, the method and cost are typed by hand.
  useEffect(() => {
    if (canEdit) api<{ rates: ShippingRate[] }>("/shipping/options").then((o) => setRates(o.rates)).catch(() => setRates([]));
  }, [canEdit]);

  // A rate that is free from a certain amount follows the products as they are added and removed.
  const productsTotal = lines.reduce((sum, l) => sum + Number(l.price) * (/^\d+$/.test(l.quantity) ? Number(l.quantity) : 0), 0);
  const rate = deliver ? rates.find((r) => r.id === rateId) : undefined;
  const rateCost = rate ? costOf(rate, productsTotal) : null;
  useEffect(() => {
    if (rateCost !== null) setShippingCost(rateCost);
  }, [rateCost]);

  function chooseRate(id: string) {
    setRateId(id);
    const chosen = rates.find((r) => r.id === id);
    if (chosen) setShippingMethod(chosen.name);
  }
  function deliverTo(address: boolean) {
    setDeliver(address);
    // A pickup has nothing to ship, so a rate's cost no longer applies.
    if (!address && rateId) { setRateId(""); setShippingCost(""); }
  }

  const started = Boolean(lines.length || contact.name || contact.email || contact.phone);
  useUnsavedWarning(started && !busy);

  async function choose(id: string) {
    try {
      const c = await api<Customer>(`/customers/${id}`);
      setCustomerId(c.id);
      setContact({ name: c.name, email: c.email ?? "", phone: c.phone ?? "" });
      setAddress(c.addresses[0] ? toDraft(c.addresses[0]) : emptyAddress());
      setCustomerQuery("");
    } catch (err) {
      fail(orderError(err, "That customer couldn't load. Try again."));
    }
  }

  // Arriving from "New order" on a customer.
  useEffect(() => {
    if (fromCustomer && canEdit && seesCustomers) void choose(fromCustomer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromCustomer]);

  if (!canEdit) {
    if (!canView(me.permissions, "orders")) return <ModulePlaceholder moduleKey="orders" />;
    return <PageMessage title="You can't add orders" href="/orders" link="Back to orders">Your role can look at orders but not change them. Ask the store owner if you need to.</PageMessage>;
  }

  function fail(text: string) {
    setError(text);
    messages.current?.scrollIntoView({ block: "center" });
  }

  const money = (value: number) => formatPrice(String(value), me.currency);
  const quantityOf = (line: Line) => (/^\d+$/.test(line.quantity) ? Number(line.quantity) : 0);
  const subtotal = lines.reduce((sum, l) => sum + Number(l.price) * quantityOf(l), 0);
  const extra = amount(shippingCost);
  const less = amount(discount);
  const codeDiscount = affiliate ? percentOf(subtotal, affiliate.discountRate, me.currency) : 0;
  // The affiliate's code comes off first; a discount code never takes more than what is left of the products.
  const belowMinimum = coupon?.minSubtotal != null && subtotal < Number(coupon.minSubtotal);
  const couponDiscount = !coupon || belowMinimum ? 0 : Math.max(0, Math.min(coupon.type === "PERCENT" ? percentOf(subtotal, coupon.value, me.currency) : Number(coupon.value), subtotal - codeDiscount));
  const total = extra === null || less === null ? null : subtotal + extra - less - codeDiscount - couponDiscount;

  function add(p: OrderProduct) {
    setError(null);
    setLines((list) =>
      list.some((l) => l.variantId === p.variantId)
        ? list.map((l) => (l.variantId === p.variantId ? { ...l, quantity: String(quantityOf(l) + 1) } : l))
        : [...list, { ...p, quantity: "1" }],
    );
  }

  /** Catches what would be confusing to get back from the server. */
  function firstProblem(): string | null {
    if (!lines.length) return "Add at least one product.";
    const line = lines.find((l) => quantityOf(l) < 1);
    if (line) return `Enter how many of ${nameOf(line)}.`;
    if (!contact.name.trim()) return "Enter the customer's name.";
    if (rules.requireEmail && !contact.email.trim()) return "Enter an email address. The store asks for one on every order.";
    if (rules.requirePhone && !contact.phone.trim()) return "Enter a phone number. The store asks for one on every order.";
    if (!contact.email.trim() && !contact.phone.trim()) return "Enter an email address or a phone number.";
    if (deliver && !address.line1.trim()) return "Enter the street address, or choose that the customer picks it up.";
    if (deliver && !address.city.trim()) return "Enter the city.";
    if (deliver && !address.country) return "Choose the country.";
    if (billing && (!billing.line1.trim() || !billing.city.trim() || !billing.country)) return "Enter the street, city and country of the billing address.";
    if (total === null) return "Enter the shipping cost and discount as plain numbers.";
    if (affiliateText.trim()) return `Press Apply to use the affiliate code ${affiliateText.trim()}, or clear it.`;
    if (couponText.trim()) return `Press Apply to use the discount code ${couponText.trim()}, or clear it.`;
    if (coupon && belowMinimum) return `The discount code ${coupon.code} needs products worth at least ${formatPrice(coupon.minSubtotal!, me.currency)}. Add more, or remove the code.`;
    if (total < 0) return "The discount is more than the order costs.";
    return null;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const problem = firstProblem();
    if (problem) return fail(problem);
    setBusy(true);
    try {
      const order = await api<Order>("/orders", {
        method: "POST",
        json: {
          customerId,
          channel,
          ...contact,
          shippingAddress: deliver ? toJson(address) : null,
          billingAddress: billing && toJson(billing),
          shippingMethod: deliver ? shippingMethod : null,
          items: lines.map((l) => ({ variantId: l.variantId, quantity: quantityOf(l), unitPrice: l.price })),
          shippingCost,
          discount,
          affiliate: affiliate && { code: affiliate.code, discountRate: affiliate.discountRate },
          discountCode: coupon && { code: coupon.code, type: coupon.type, value: coupon.value },
        },
      });
      router.replace(`/orders/${order.id}`);
    } catch (err) {
      setBusy(false);
      fail(orderError(err, "The order couldn't be saved. Try again."));
    }
  }

  const contactInput = (f: keyof typeof contact) => ({
    id: f,
    value: contact[f],
    autoComplete: "off",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setContact({ ...contact, [f]: e.target.value }),
  });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="New order" description="For an order taken by phone, message or in person." />

      <div ref={messages} className="empty:hidden">{error && <Alert tone="error">{error}</Alert>}</div>

      <form onSubmit={save} noValidate className="record-grid">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel>
            <PanelHeader title="Products" description="Only live products can be ordered. Their stock goes down when you place the order." />
            {lines.length > 0 && (
              <ul className="mt-3 divide-y divide-line-soft border-y border-line-soft">
                {lines.map((l) => (
                  <li key={l.variantId} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="min-w-0 flex-1 basis-40">
                      <span className="block break-words font-medium">{nameOf(l)}</span>
                      <span className="block text-note text-muted">{l.sku}, {formatPrice(l.price, me.currency)} each</span>
                      {quantityOf(l) > l.stock && <span className="block text-note text-warning">Only {l.stock} in stock</span>}
                    </span>
                    <Input
                      aria-label={`Quantity of ${nameOf(l)}`}
                      inputMode="numeric"
                      value={l.quantity}
                      maxLength={5}
                      onChange={(e) => setLines(lines.map((other) => (other === l ? { ...l, quantity: e.target.value.trim() } : other)))}
                      className="w-20 text-right"
                    />
                    <span className="min-w-[90px] text-right font-medium tabular-nums">{money(Number(l.price) * quantityOf(l))}</span>
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${nameOf(l)}`} onClick={() => setLines(lines.filter((other) => other !== l))}><Trash2 aria-hidden /></Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="space-y-3 p-4 pt-3">
              <Input
                type="search"
                aria-label="Find a product"
                placeholder="Find a product by name or SKU"
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                // Enter in a search box shouldn't place the order.
                onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
              />
              {products.error && <Alert tone="error">{products.error}</Alert>}
              {products.results?.length === 0 && <p className="text-sm text-muted">{productQuery.trim() ? "No live products match." : "There are no live products yet. Add them in the catalog first."}</p>}
              {products.results && products.results.length > 0 && (
                <ul className="max-h-72 divide-y divide-line-soft overflow-y-auto rounded-control border border-line">
                  {products.results.map((p) => (
                    <li key={p.variantId} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{nameOf(p)}</span>
                        <span className={cn("block truncate text-note", p.stock ? "text-muted" : "text-warning")}>{p.sku}, {p.stock ? `${p.stock.toLocaleString("en")} in stock` : "out of stock"}</span>
                      </span>
                      <span className="whitespace-nowrap">{formatPrice(p.price, me.currency)}</span>
                      <Button type="button" variant="secondary" size="sm" aria-label={`Add ${nameOf(p)}`} disabled={!p.stock} onClick={() => add(p)}><Plus aria-hidden />Add</Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Customer" description={seesCustomers ? "Find someone you know, or type the details of a new buyer." : undefined} />
            <div className="space-y-4 p-4 pt-3">
              {seesCustomers && (
                <div className="space-y-2">
                  <Input
                    type="search"
                    aria-label="Find a customer"
                    placeholder="Find a customer by name, email or phone"
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                  />
                  {customers.error && <Alert tone="error">{customers.error}</Alert>}
                  {customers.results?.items.length === 0 && <p className="text-sm text-muted">No customers match. Type their details below.</p>}
                  {customers.results && customers.results.items.length > 0 && (
                    <ul className="divide-y divide-line-soft rounded-control border border-line">
                      {customers.results.items.map((c: CustomerSummary) => (
                        <li key={c.id}>
                          <button type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-sunken" onClick={() => choose(c.id)}>
                            <span className="block truncate font-medium">{c.name}</span>
                            <span className="block truncate text-note text-muted">{[c.email, c.phone].filter(Boolean).join(", ")}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {customerId && (
                    <p className="text-sm text-ink-soft">
                      This order will be linked to a saved customer.{" "}
                      <button type="button" className="font-medium text-primary hover:underline" onClick={() => { setCustomerId(null); setContact({ name: "", email: "", phone: "" }); setAddress(emptyAddress()); }}>Someone else</button>
                    </p>
                  )}
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2"><Field label="Name" htmlFor="name" required><Input {...contactInput("name")} maxLength={120} /></Field></div>
                <Field label="Email" htmlFor="email" required={rules.requireEmail}><Input {...contactInput("email")} type="email" maxLength={254} /></Field>
                <Field label="Phone" htmlFor="phone" required={rules.requirePhone}><Input {...contactInput("phone")} type="tel" maxLength={40} /></Field>
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Delivery" />
            <div className="space-y-4 p-4 pt-3">
              <fieldset className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <legend className="sr-only">How the customer gets the order</legend>
                <label className="flex items-center gap-2"><input type="radio" name="delivery" checked={deliver} onChange={() => deliverTo(true)} />Send to an address</label>
                <label className="flex items-center gap-2"><input type="radio" name="delivery" checked={!deliver} onChange={() => deliverTo(false)} />Customer picks it up</label>
              </fieldset>
              {deliver && <AddressFields address={address} onChange={(patch) => setAddress({ ...address, ...patch })} />}
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={billing !== null} onChange={(e) => setBilling(e.target.checked ? emptyAddress(address.country) : null)} />{deliver ? "Use a different billing address" : "Add a billing address"}</label>
              {billing && <AddressFields address={billing} onChange={(patch) => setBilling({ ...billing, ...patch })} />}
            </div>
          </Panel>
        </div>

        <Panel className="lg:sticky lg:top-20">
          <PanelHeader title="Summary" />
          <div className="space-y-4 p-4 pt-3">
            <Field label="Channel" htmlFor="channel" hint="Where the order came from.">
              <Select id="channel" value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
                {Object.entries(CHANNELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </Select>
            </Field>
            {deliver && rates.length > 0 && (
              <Field
                label="Shipping rate"
                htmlFor="shippingRate"
                hint={rate && isFree(rate, productsTotal) ? `Free: the products cost ${formatPrice(rate.freeOver, me.currency)} or more.` : "Fills in the method and cost below."}
              >
                <Select id="shippingRate" value={rateId} onChange={(e) => chooseRate(e.target.value)}>
                  <option value="">{shippingMethod || shippingCost ? "Typed by hand" : "Choose a rate"}</option>
                  {rates.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}: {isFree(r, productsTotal) ? "free" : formatPrice(r.price, me.currency)}{r.freeOver && !isFree(r, productsTotal) ? `, free from ${formatPrice(r.freeOver, me.currency)}` : ""}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {deliver && <Field label="Shipping method" htmlFor="shippingMethod" optional><Input id="shippingMethod" maxLength={80} autoComplete="off" placeholder="Courier (2–3 days)" value={shippingMethod} onChange={(e) => { setShippingMethod(e.target.value); setRateId(""); }} /></Field>}
            <Field label="Shipping cost" htmlFor="shippingCost"><Input id="shippingCost" inputMode="decimal" placeholder="0" value={shippingCost} onChange={(e) => { setShippingCost(e.target.value); setRateId(""); }} /></Field>
            <Field label="Discount" htmlFor="discount" hint="An amount to take off, not a percentage."><Input id="discount" inputMode="decimal" placeholder="0" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
            <CodeField<DiscountCode>
              id="discountCode"
              label="Discount code"
              path="/orders/discount-code"
              value={coupon}
              describe={(c) => `${discountValue(c, me.currency)} off${c.minSubtotal ? `, from ${formatPrice(c.minSubtotal, me.currency)}` : ""}`}
              onChange={(c) => { setCoupon(c); setError(null); }}
              text={couponText}
              onText={setCouponText}
            />
            {coupon && belowMinimum && <p className="text-note text-warning">The products cost less than {formatPrice(coupon.minSubtotal!, me.currency)}, so {coupon.code} doesn&apos;t work yet.</p>}
            <CodeField<AffiliateCode> id="affiliate" label="Affiliate code" path="/orders/affiliate-code" value={affiliate} describe={(a) => a.name} onChange={(a) => { setAffiliate(a); setError(null); }} text={affiliateText} onText={setAffiliateText} />
            <dl className="space-y-1.5 border-t border-line-soft pt-4 text-sm tabular-nums">
              <div className="flex justify-between gap-4"><dt className="text-muted">Products</dt><dd>{money(subtotal)}</dd></div>
              {affiliate && codeDiscount > 0 && <div className="flex justify-between gap-4"><dt className="min-w-0 truncate text-muted">{affiliate.code} ({affiliate.discountRate}%)</dt><dd>−{money(codeDiscount)}</dd></div>}
              {coupon && couponDiscount > 0 && <div className="flex justify-between gap-4"><dt className="min-w-0 truncate text-muted">{coupon.code}{coupon.type === "PERCENT" && ` (${coupon.value}%)`}</dt><dd>−{money(couponDiscount)}</dd></div>}
              <div className="flex justify-between gap-4 border-t border-line pt-2 font-semibold"><dt>Total</dt><dd>{total === null ? "—" : money(total)}</dd></div>
            </dl>
            <Button type="submit" loading={busy} className="w-full">Place order</Button>
            <p className="text-note text-muted">The order starts as not paid. Mark it as paid when the money arrives.</p>
          </div>
        </Panel>
      </form>
    </div>
  );
}

/** The code a customer mentions. It is checked first, so the discount is in the total before the order is placed. */
function CodeField<T extends { code: string }>({ id, label, path, value, describe, onChange, text: code, onText: setCode }: {
  id: string;
  label: string;
  /** Where to look the code up. */
  path: string;
  value: T | null;
  /** What to say beside a code that was accepted. */
  describe: (value: T) => string;
  onChange: (value: T | null) => void;
  /** What is typed but not applied yet. */
  text: string;
  onText: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function apply() {
    if (!code.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await api<T>(`${path}?code=${encodeURIComponent(code.trim())}`));
      setCode("");
    } catch (err) {
      setError(orderError(err, "The code couldn't be checked. Try again."));
    }
    setBusy(false);
  }

  if (value) {
    return (
      <div className="text-sm">
        <p className="text-note font-medium">{label}</p>
        <p className="mt-1.5 flex items-baseline justify-between gap-3">
          <span className="min-w-0 break-words"><span className="font-medium">{value.code}</span> <span className="text-muted">{describe(value)}</span></span>
          <button type="button" className="font-medium text-primary hover:underline" onClick={() => onChange(null)}>Remove</button>
        </p>
      </div>
    );
  }
  return (
    <Field label={label} htmlFor={id} optional error={error}>
      <div className="flex gap-2">
        <Input
          id={id}
          value={code}
          maxLength={20}
          autoComplete="off"
          aria-invalid={Boolean(error)}
          onChange={(e) => { setCode(e.target.value.toUpperCase()); setError(null); }}
          // Enter checks the code instead of placing the order.
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void apply(); } }}
        />
        <Button type="button" variant="secondary" loading={busy} disabled={!code.trim()} onClick={apply}>Apply</Button>
      </div>
    </Field>
  );
}
