"use client";

import { useMemo, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { countries } from "@/lib/countries";
import { formatMoney } from "@/lib/utils";
import { StaffNotifications } from "./staff-notifications";
import { StoreForm } from "./store-form";
import { useStoreForm } from "./use-store-form";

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

/** Settings → General: the store's details, address and defaults. */
export default function GeneralSettingsPage() {
  const store = useStoreForm("Store details");
  const { allowed, saved, form, set } = store;
  const options = useOptions();
  const [editDefaults, setEditDefaults] = useState(false);

  if (!allowed) return <ModulePlaceholder moduleKey="settings" />;

  const currencyChanged = saved && form && saved.currency !== form.currency;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="General" />

      <StoreForm store={store} rows={6} onDone={() => setEditDefaults(false)}>
        {form && (
          <>
          <Panel>
            <PanelHeader title="Store details" />
            <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
              <Field label="Store name" htmlFor="name" required>
                <Input id="name" maxLength={80} value={form.name} onChange={set("name")} required />
              </Field>
              <Field label="Store email" htmlFor="contactEmail" hint="Customers reply to this address">
                <Input id="contactEmail" type="email" maxLength={254} value={form.contactEmail} onChange={set("contactEmail")} placeholder="hello@yourstore.com" />
              </Field>
              <Field label="Store phone" htmlFor="phone" optional>
                <Input id="phone" type="tel" maxLength={40} value={form.phone} onChange={set("phone")} placeholder="+1 (512) 555-0100" />
              </Field>
              <Field label="Legal business name" htmlFor="legalName" optional hint="Printed on packing slips, invoices and shipping labels.">
                <Input id="legalName" maxLength={120} value={form.legalName} onChange={set("legalName")} placeholder="As registered" />
              </Field>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Billing address" />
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
            <PanelHeader
              title="Store defaults"
              action={!editDefaults && <Button variant="plain" type="button" onClick={() => setEditDefaults(true)} aria-label="Edit store defaults">Edit</Button>}
            />
            {!editDefaults ? (
              <dl className="space-y-1.5 p-4 pt-3 text-sm">
                <div className="flex justify-between gap-4"><dt className="text-muted">Currency</dt><dd className="text-right">{options.currencies.find((c) => c.code === form.currency)?.name ?? form.currency} ({form.currency})</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-muted">Time zone</dt><dd className="text-right">{form.timezone.replace(/_/g, " ")}</dd></div>
              </dl>
            ) : (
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
            )}
          </Panel>
          </>
        )}
      </StoreForm>
      <StaffNotifications />
    </div>
  );
}

function safeMoney(value: number, currency: string) {
  try { return formatMoney(value, currency); } catch { return currency; }
}
function safeTime(timeZone: string) {
  try { return new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date()); } catch { return "—"; }
}
