"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { Field, Input } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { StoreForm } from "../store-form";
import { useStoreForm } from "../use-store-form";

/** Settings → Domains: the store's website, for links customers get. The back office's own address is set on its server. */
export default function DomainsSettingsPage() {
  const store = useStoreForm("Domains");
  const { allowed, saved, form, set } = store;
  // Known only in the browser.
  const [host, setHost] = useState("");
  useEffect(() => setHost(window.location.host), []);
  if (!allowed) return <ModulePlaceholder moduleKey="settings" />;

  return (
    <>
      <PageHeader title="Domains" />
      <StoreForm store={store} rows={2}>
        {form && (
          <>
            <Panel>
              <PanelHeader title="Store website" description="Where customers shop or read about the store. Emails link to it, and to the policies on it." />
              <div className="space-y-3 p-4 pt-3">
                <Field label="Website address" htmlFor="websiteUrl" optional hint="Saved as https://, without a slash at the end.">
                  <Input id="websiteUrl" type="url" inputMode="url" maxLength={200} autoComplete="url" spellCheck={false} value={form.websiteUrl} onChange={set("websiteUrl")} placeholder="https://shop.example.com" />
                </Field>
                {saved?.websiteUrl && (
                  <p className="text-sm">
                    <a href={saved.websiteUrl} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">Open {saved.websiteUrl.replace(/^https?:\/\//, "")}</a>
                    <span className="text-muted"> · Pages are expected at {saved.websiteUrl}/pages/&lt;address&gt;, as set under </span>
                    <Link href="/content" className="font-medium text-primary hover:underline">Content</Link>.
                  </p>
                )}
              </div>
            </Panel>

            <Panel className="pb-4">
              <PanelHeader title="Back office" description="Set on the server it runs on (BETTER_AUTH_URL and WEB_ORIGIN in its .env), not here." />
              <dl className="space-y-1.5 px-4 pt-3 text-sm">
                <div className="flex justify-between gap-4"><dt className="text-muted">Address</dt><dd className="text-right">{host}</dd></div>
              </dl>
            </Panel>
          </>
        )}
      </StoreForm>
    </>
  );
}
