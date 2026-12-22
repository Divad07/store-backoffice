"use client";

import { ModulePlaceholder } from "@/components/module-placeholder";
import { Field, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { LOCALES, localeName } from "@/lib/locales";
import { StoreForm } from "../store-form";
import { useStoreForm } from "../use-store-form";

/** A fixed day and amount, so formats can be compared. */
const SAMPLE_DATE = new Date(Date.UTC(2026, 11, 22, 12));
const SAMPLE_AMOUNT = 1234.5;

/** Settings → Languages: how dates, numbers and money look in what customers get. The back office stays in English. */
export default function LanguagesSettingsPage() {
  const store = useStoreForm("Languages");
  const { allowed, saved, form, setValue } = store;
  if (!allowed) return <ModulePlaceholder moduleKey="settings" />;

  const currency = saved?.currency ?? "USD";
  const sample = (locale: string) => ({
    date: new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(SAMPLE_DATE),
    short: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(SAMPLE_DATE),
    money: new Intl.NumberFormat(locale, { style: "currency", currency }).format(SAMPLE_AMOUNT),
    number: new Intl.NumberFormat(locale).format(SAMPLE_AMOUNT),
  });

  return (
    <>
      <PageHeader title="Languages" />
      <StoreForm store={store} rows={2}>
        {form && (
          <>
            <Panel>
              <PanelHeader title="Format for customers" description="How dates, numbers and money are written in customer emails, invoices, packing slips and shipping labels." />
              <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
                <Field label="Format" htmlFor="locale">
                  <Select id="locale" value={form.locale} onChange={(e) => setValue("locale", e.target.value)}>
                    {LOCALES.map((l) => <option key={l} value={l}>{localeName(l)}</option>)}
                  </Select>
                </Field>
                <dl className="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-1.5 rounded-control bg-sunken p-3 text-sm" aria-live="polite">
                  {Object.entries({ "Order date": sample(form.locale).date, "On invoices": sample(form.locale).short, Money: sample(form.locale).money, Numbers: sample(form.locale).number }).map(([label, value]) => (
                    <div key={label} className="contents">
                      <dt className="text-muted">{label}</dt>
                      <dd className="font-medium tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Panel>

            <Panel className="pb-4">
              <PanelHeader title="Words" description="Email templates are yours to write, in any language. Invoices, packing slips and the back office itself use English words." />
              <dl className="space-y-1.5 px-4 pt-3 text-sm">
                <div className="flex justify-between gap-4"><dt className="text-muted">Back office</dt><dd className="text-right">English</dd></div>
              </dl>
            </Panel>
          </>
        )}
      </StoreForm>
    </>
  );
}
