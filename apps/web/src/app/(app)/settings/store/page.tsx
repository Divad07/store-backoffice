"use client";

import { useEffect, useMemo, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/feedback";
import { PageHeader, SaveBar, Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { countries } from "@/lib/countries";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { formatDateTime, formatMoney } from "@/lib/utils";

interface StoreSettings {
  name: string;
  contactEmail: string | null;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  currency: string;
  timezone: string;
  shipsFrom: string | null;
  taxName: string | null;
  taxRate: string | null;
  updatedAt: string;
}
type Form = Record<Exclude<keyof StoreSettings, "updatedAt">, string>;
const FIELDS: (keyof Form)[] = ["name", "contactEmail", "phone", "addressLine1", "addressLine2", "city", "region", "postalCode", "country", "currency", "timezone", "shipsFrom", "taxName", "taxRate"];

const toForm = (s: StoreSettings): Form => Object.fromEntries(FIELDS.map((f) => [f, s[f] ?? ""])) as Form;

/** Lists built from the browser's own data, so they match what the API accepts. */
function useOptions() {
  return useMemo(() => {
    const currencyNames = new Intl.DisplayNames(["en"], { type: "currency", fallback: "code" });
    const currencies = Intl.supportedValuesOf("currency")
      .map((code) => ({ code, name: currencyNames.of(code) ?? code }))
      .filter((c) => c.name !== c.code)
      .sort((x, y) => x.code.localeCompare(y.code));
    const timezones = ["UTC", ...Intl.supportedValuesOf("timeZone").filter((t) => t !== "UTC")];
    return { countries: countries(), currencies, timezones };
  }, []);
}

export default function StoreDetailsPage() {
  const { me, refresh } = useSession();
  const toast = useToast();
  const options = useOptions();
  const [saved, setSaved] = useState<StoreSettings | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (me.permissions.settings !== "edit") return;
    api<StoreSettings>("/store-settings")
      .then((s) => { setSaved(s); setForm(toForm(s)); })
      .catch((e: Error) => setError(e.message));
  }, [me.permissions.settings]);

  const dirty = saved && form ? FIELDS.some((f) => (saved[f] ?? "") !== form[f]) : false;
  useUnsavedWarning(dirty);

  if (me.permissions.settings !== "edit") return <ModulePlaceholder moduleKey="settings" />;

  const set = (f: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((cur) => (cur ? { ...cur, [f]: e.target.value } : cur));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const body = Object.fromEntries(FIELDS.map((f) => [f, form[f].trim() === "" && f !== "name" ? null : form[f]]));
      const res = await api<{ settings: StoreSettings; changed: string[] }>("/store-settings", { method: "PUT", json: body });
      setSaved(res.settings);
      setForm(toForm(res.settings));
      toast(res.changed.length ? "Store details saved." : "Nothing changed.");
      if (["name", "currency", "shipsFrom"].some((f) => res.changed.includes(f))) await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message.replace(/^\w+: /, "").replace(/; \w+: /g, ". ") : "The store details couldn't be saved.");
    } finally {
      setBusy(false);
    }
  }

  const currencyChanged = saved && form && saved.currency !== form.currency;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Store details"
        description="How your store appears in the back office and in emails to staff, and the currency and time zone it works in."
      />

      {error && <Alert tone="error">{error}</Alert>}

      {!form ? (
        !error && (
          <div role="status" aria-label="Loading store details" className="space-y-3 card p-4">
            <Skeleton className="h-4 w-32" />
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-9" />)}
          </div>
        )
      ) : (
        <form onSubmit={save} className="space-y-4" noValidate>
          <Panel>
            <PanelHeader title="Store" description="The name shows in the sidebar, on the sign-in page and in staff emails." />
            <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Store name" htmlFor="name" required>
                  <Input id="name" maxLength={80} value={form.name} onChange={set("name")} required />
                </Field>
              </div>
              <Field label="Contact email" htmlFor="contactEmail" hint="Where customers and staff can reach the store.">
                <Input id="contactEmail" type="email" maxLength={254} value={form.contactEmail} onChange={set("contactEmail")} placeholder="hello@yourstore.com" />
              </Field>
              <Field label="Phone" htmlFor="phone" optional>
                <Input id="phone" type="tel" maxLength={40} value={form.phone} onChange={set("phone")} placeholder="+63 2 8123 4567" />
              </Field>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Address" description="Your business address, for invoices and shipping labels later." />
            <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Street address" htmlFor="addressLine1">
                  <Input id="addressLine1" maxLength={120} value={form.addressLine1} onChange={set("addressLine1")} autoComplete="address-line1" />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Apartment, suite, floor" htmlFor="addressLine2" optional>
                  <Input id="addressLine2" maxLength={120} value={form.addressLine2} onChange={set("addressLine2")} autoComplete="address-line2" />
                </Field>
              </div>
              <Field label="City" htmlFor="city">
                <Input id="city" maxLength={80} value={form.city} onChange={set("city")} autoComplete="address-level2" />
              </Field>
              <Field label="State, province or region" htmlFor="region">
                <Input id="region" maxLength={80} value={form.region} onChange={set("region")} autoComplete="address-level1" />
              </Field>
              <Field label="Postal code" htmlFor="postalCode">
                <Input id="postalCode" maxLength={20} value={form.postalCode} onChange={set("postalCode")} autoComplete="postal-code" />
              </Field>
              <Field label="Country" htmlFor="country">
                <Select id="country" value={form.country} onChange={set("country")}>
                  <option value="">Choose a country</option>
                  {options.countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </Select>
              </Field>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Currency and time zone" description="The store works in one currency. The time zone decides when “today” starts on the dashboard and in reports." />
            <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
              <Field label="Currency" htmlFor="currency" hint={<>Prices will show like <strong className="font-semibold text-ink-soft">{safeMoney(1234.5, form.currency)}</strong></>}>
                <Select id="currency" value={form.currency} onChange={set("currency")}>
                  {options.currencies.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
                </Select>
              </Field>
              <Field label="Time zone" htmlFor="timezone" hint={<>Now there: <strong className="font-semibold text-ink-soft">{safeTime(form.timezone)}</strong></>}>
                <Select id="timezone" value={form.timezone} onChange={set("timezone")}>
                  {options.timezones.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
                </Select>
              </Field>
              {currencyChanged && (
                <div className="sm:col-span-2">
                  <Alert tone="info">Changing the currency doesn&apos;t convert any amounts. Do it before you add products and take orders.</Alert>
                </div>
              )}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Shipping and tax" description="Shown on orders. A new tax rate only applies to orders placed from then on." />
            <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Orders ship from" htmlFor="shipsFrom" optional>
                  <Input id="shipsFrom" maxLength={80} value={form.shipsFrom} onChange={set("shipsFrom")} placeholder="Main warehouse" />
                </Field>
              </div>
              <Field label="Tax name" htmlFor="taxName" optional>
                <Input id="taxName" maxLength={20} value={form.taxName} onChange={set("taxName")} placeholder="VAT" />
              </Field>
              <Field label="Tax rate (%)" htmlFor="taxRate" optional hint="Already included in your prices, so it doesn't change any totals. Leave empty for no tax.">
                <Input id="taxRate" inputMode="decimal" maxLength={6} value={form.taxRate} onChange={set("taxRate")} placeholder="17" />
              </Field>
            </div>
          </Panel>

          <SaveBar dirty={dirty} status={saved && `Last saved ${formatDateTime(saved.updatedAt)}`}>
            {dirty && <Button type="button" variant="ghost" onClick={() => { setForm(toForm(saved!)); setError(null); }} disabled={busy}>Discard</Button>}
            <Button type="submit" loading={busy} disabled={!dirty || !form.name.trim()}>Save changes</Button>
          </SaveBar>
        </form>
      )}
    </div>
  );
}

function safeMoney(value: number, currency: string) {
  try { return formatMoney(value, currency); } catch { return currency; }
}
function safeTime(timeZone: string) {
  try { return new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date()); } catch { return "—"; }
}
