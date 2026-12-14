"use client";

import { useEffect, useMemo, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { cn, formatDateTime, formatMoney } from "@/lib/utils";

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
  updatedAt: string;
}
type Form = Record<Exclude<keyof StoreSettings, "updatedAt">, string>;
const FIELDS: (keyof Form)[] = ["name", "contactEmail", "phone", "addressLine1", "addressLine2", "city", "region", "postalCode", "country", "currency", "timezone"];

const toForm = (s: StoreSettings): Form => Object.fromEntries(FIELDS.map((f) => [f, s[f] ?? ""])) as Form;

/** Lists built from the browser's own data, so they match what the API accepts. */
function useOptions() {
  return useMemo(() => {
    const regionNames = new Intl.DisplayNames(["en"], { type: "region", fallback: "code" });
    const currencyNames = new Intl.DisplayNames(["en"], { type: "currency", fallback: "code" });
    const skip = new Set(["EU", "EZ", "UN", "QO", "ZZ", "XA", "XB"]);
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const countries: { code: string; name: string }[] = [];
    for (const a of letters) for (const b of letters) {
      const code = a + b;
      const name = regionNames.of(code);
      if (name && name !== code && !skip.has(code)) countries.push({ code, name });
    }
    countries.sort((x, y) => x.name.localeCompare(y.name));
    const currencies = Intl.supportedValuesOf("currency")
      .map((code) => ({ code, name: currencyNames.of(code) ?? code }))
      .filter((c) => c.name !== c.code)
      .sort((x, y) => x.code.localeCompare(y.code));
    const timezones = ["UTC", ...Intl.supportedValuesOf("timeZone").filter((t) => t !== "UTC")];
    return { countries, currencies, timezones };
  }, []);
}

export default function StoreDetailsPage() {
  const { me, refresh } = useSession();
  const options = useOptions();
  const [saved, setSaved] = useState<StoreSettings | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (me.permissions.settings !== "edit") return;
    api<StoreSettings>("/store-settings")
      .then((s) => { setSaved(s); setForm(toForm(s)); })
      .catch((e: Error) => setError(e.message));
  }, [me.permissions.settings]);

  if (me.permissions.settings !== "edit") return <ModulePlaceholder moduleKey="settings" />;

  const dirty = saved && form ? FIELDS.some((f) => (saved[f] ?? "") !== form[f]) : false;
  const set = (f: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setNotice(null);
    setForm((cur) => (cur ? { ...cur, [f]: e.target.value } : cur));
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const body = Object.fromEntries(FIELDS.map((f) => [f, form[f].trim() === "" && f !== "name" ? null : form[f]]));
      const res = await api<{ settings: StoreSettings; changed: string[] }>("/store-settings", { method: "PUT", json: body });
      setSaved(res.settings);
      setForm(toForm(res.settings));
      setNotice(res.changed.length ? "Store details saved." : "Nothing changed.");
      if (res.changed.includes("name") || res.changed.includes("currency")) await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message.replace(/^\w+: /, "").replace(/; \w+: /g, ". ") : "The store details couldn't be saved.");
    } finally {
      setBusy(false);
    }
  }

  const currencyChanged = saved && form && saved.currency !== form.currency;

  return (
    <div className="mx-auto max-w-[760px] space-y-6">
      <div>
        <BackLink href="/settings">Back to Settings</BackLink>
        <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.02em]">Store details</h1>
        <p className="mt-2 text-[15px] text-ink-soft">
          How your store appears in the back office and in emails to staff, and the currency and time zone it works in.
        </p>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      {!form ? (
        <Panel><p className="px-5 py-6 text-sm text-muted">Loading store details…</p></Panel>
      ) : (
        <form onSubmit={save} className="space-y-6" noValidate>
          <Panel>
            <PanelHeader title="Store" description="The name shows in the sidebar, on the sign-in page and in staff emails." />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Store name" htmlFor="name">
                  <Input id="name" maxLength={80} value={form.name} onChange={set("name")} required />
                </Field>
              </div>
              <Field label="Contact email" htmlFor="contactEmail" hint="Where customers and staff can reach the store.">
                <Input id="contactEmail" type="email" maxLength={254} value={form.contactEmail} onChange={set("contactEmail")} placeholder="hello@yourstore.com" />
              </Field>
              <Field label="Phone" htmlFor="phone" hint="Optional.">
                <Input id="phone" type="tel" maxLength={40} value={form.phone} onChange={set("phone")} placeholder="+63 2 8123 4567" />
              </Field>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Address" description="Your business address, for invoices and shipping labels later." />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Street address" htmlFor="addressLine1">
                  <Input id="addressLine1" maxLength={120} value={form.addressLine1} onChange={set("addressLine1")} autoComplete="address-line1" />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Apartment, suite, floor" htmlFor="addressLine2" hint="Optional.">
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
            <PanelHeader title="Currency and time zone" description="The plan launches with one currency. Time zone decides when “today” starts on the dashboard and in reports." />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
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

          <div
            className={cn(
              "flex items-center gap-3 rounded-[var(--radius-panel)] border border-line bg-surface px-4 py-3",
              dirty && "sticky bottom-4 z-20 shadow-[0_8px_24px_-12px_rgba(22,32,42,0.35)]",
            )}
          >
            <p className="min-w-0 truncate text-sm text-muted">
              {dirty ? "Unsaved changes" : saved ? `Last saved ${formatDateTime(saved.updatedAt)}` : ""}
            </p>
            <div className="ml-auto flex shrink-0 gap-2">
              {dirty && <Button type="button" variant="ghost" onClick={() => { setForm(toForm(saved!)); setNotice(null); setError(null); }} disabled={busy}>Discard</Button>}
              <Button type="submit" loading={busy} disabled={!dirty || !form.name.trim()}>Save changes</Button>
            </div>
          </div>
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
