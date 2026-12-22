"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { Alert, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { StoreForm } from "../store-form";
import { useStoreForm } from "../use-store-form";

interface PolicyPage { id: string; title: string; slug: string; live: boolean; url: string | null }
interface PolicyOptions { websiteUrl: string | null; pages: PolicyPage[] }

const POLICIES = [
  { field: "refundPolicyId", label: "Refund policy", example: "returns, refunds and exchanges" },
  { field: "privacyPolicyId", label: "Privacy policy", example: "what you do with customers' details" },
  { field: "shippingPolicyId", label: "Shipping policy", example: "where you ship, how long it takes, what it costs" },
  { field: "termsPolicyId", label: "Terms of service", example: "the terms of buying from you" },
] as const;

/** Settings → Policies: which Content pages are the store's policies. Emails and invoices link to them once they are live. */
export default function PoliciesSettingsPage() {
  const store = useStoreForm("Policies");
  const { allowed, saved, form, setValue } = store;
  const [options, setOptions] = useState<PolicyOptions | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    api<PolicyOptions>("/store-settings/policies").then(setOptions).catch((e: Error) => setError(e.message));
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="settings" />;

  const website = saved?.websiteUrl ?? null;
  const byId = new Map(options?.pages.map((p) => [p.id, p]));

  return (
    <>
      <PageHeader title="Policies" />
      {error && <Alert tone="error">The pages couldn&apos;t load: {error}</Alert>}
      {saved && !website && (
        <Alert tone="warning">
          The store has no website address yet, so emails and invoices can&apos;t link to the policies.{" "}
          <Link href="/settings/domains" className="font-medium underline">Add it in Domains</Link>.
        </Alert>
      )}
      <StoreForm store={store} rows={4}>
        {form && options && (
          <>
            <Panel>
              <PanelHeader
                title="Store policies"
                description="Write each policy as a page under Content, then choose it here. Customer emails can link to the live ones, and invoices list them."
              />
              <ul className="divide-y divide-line-soft px-4 pb-1">
                {POLICIES.map(({ field, label, example }) => {
                  const page = byId.get(form[field]);
                  return (
                    <li key={field} className="grid gap-x-4 gap-y-1.5 py-3 sm:grid-cols-[180px_1fr]">
                      <div>
                        <label htmlFor={field} className="text-sm font-medium">{label}</label>
                        <p className="text-note text-muted">About {example}.</p>
                      </div>
                      <div className="space-y-1.5">
                        <Select id={field} value={form[field]} onChange={(e) => setValue(field, e.target.value)}>
                          <option value="">No page</option>
                          {options.pages.map((p) => <option key={p.id} value={p.id}>{p.title}{p.live ? "" : " (draft)"}</option>)}
                        </Select>
                        {page && (
                          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-note">
                            {page.live ? <Badge tone="good">Live</Badge> : <Badge tone="warn">Draft: not linked until it is live</Badge>}
                            {page.live && website && <a href={`${website}/pages/${page.slug}`} target="_blank" rel="noreferrer" className="break-all text-primary hover:underline">{website}/pages/{page.slug}</a>}
                            <Link href={`/content/pages/${page.id}`} className="font-medium text-primary hover:underline">Edit page</Link>
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {options.pages.length === 0 && (
                <p className="px-4 pb-4 text-sm text-muted">
                  There are no pages yet. <Link href="/content/pages/new" className="font-medium text-primary hover:underline">Write one under Content</Link>.
                </p>
              )}
            </Panel>

            <Panel className="pb-4">
              <PanelHeader title="In emails" />
              <p className="px-4 pt-3 text-sm text-ink-soft">
                Templates can use <strong className="font-semibold">Links to the policies</strong>, a line with every live policy, or the address of one, such as{" "}
                <strong className="font-semibold">Refund policy address</strong>. The original email layout puts the links at the bottom of every email.{" "}
                <Link href="/marketing/templates/layout" className="font-medium text-primary hover:underline">Email layout</Link>
              </p>
            </Panel>
          </>
        )}
      </StoreForm>
    </>
  );
}
