"use client";

import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/feedback";
import { Alert, Field, Input } from "@/components/ui/form";
import { PageHeader, SaveBar, Skeleton } from "@/components/ui/page";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { contentError } from "@/lib/content";
import { canView } from "@/lib/permissions";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { formatDateTime } from "@/lib/utils";

interface Settings { googleAnalyticsId: string | null; updatedAt: string }

/** Finished but hidden until the store has a website: content/website/page.tsx shows the "not built yet" page instead. */
export function WebsiteSettings() {
  const { me } = useSession();
  const toast = useToast();
  const allowed = canView(me.permissions, "content");
  const canEdit = me.permissions.content === "edit";
  const [saved, setSaved] = useState<Settings | null>(null);
  const [analyticsId, setAnalyticsId] = useState("");
  const [error, setError] = useState<{ text: string; reload?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  function show(s: Settings) {
    setSaved(s);
    setAnalyticsId(s.googleAnalyticsId ?? "");
  }

  useEffect(() => {
    if (!allowed) return;
    api<Settings>("/content/website").then(show).catch((e: Error) => setError({ text: e.message }));
  }, [allowed]);

  const dirty = saved !== null && analyticsId.trim() !== (saved.googleAnalyticsId ?? "");
  useUnsavedWarning(dirty);

  if (!allowed) return <ModulePlaceholder moduleKey="content" />;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!saved || !dirty) return;
    setBusy(true);
    setError(null);
    try {
      show(await api<Settings>("/content/website", { method: "PUT", json: { googleAnalyticsId: analyticsId, updatedAt: saved.updatedAt } }));
      toast("Website settings saved.");
    } catch (err) {
      setError({ text: contentError(err, "The website settings couldn't be saved. Try again."), reload: err instanceof ApiError && err.code === "CONTENT_CHANGED" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-[760px] space-y-6">
      <PageHeader
        title="Website settings"
        badges={!canEdit && <Badge>View only</Badge>}
        description="Settings for the store's public website. The store's name and contact details are in Settings."
      />

      {error && (
        <Alert tone="error">
          {error.text}
          {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
        </Alert>
      )}

      {!saved ? (
        !error && (
          <div role="status" aria-label="Loading website settings" className="space-y-3 rounded-panel border border-line bg-surface p-5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-9" />
          </div>
        )
      ) : (
        <form onSubmit={save} className="space-y-6" noValidate>
          <Panel>
            <PanelHeader title="Google Analytics" description="Counts visits to the store's website. The back office itself is never tracked." />
            <div className="space-y-4 p-5 pt-3">
              <Field label="Measurement ID" htmlFor="googleAnalyticsId" optional hint="In Google Analytics: Admin, Data streams, then your website. Leave it empty to turn Google Analytics off.">
                <Input id="googleAnalyticsId" value={analyticsId} disabled={!canEdit} maxLength={40} onChange={(e) => setAnalyticsId(e.target.value)} placeholder="G-AB12CD34EF" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
              </Field>
              <Alert tone="info">Nothing is measured yet, because the store doesn&apos;t have a public website. The ID is kept here for when it does.</Alert>
            </div>
          </Panel>

          {canEdit && (
            <SaveBar dirty={dirty} status={`Last saved ${formatDateTime(saved.updatedAt)}`}>
              {dirty && <Button type="button" variant="ghost" onClick={() => { show(saved); setError(null); }} disabled={busy}>Discard</Button>}
              <Button type="submit" loading={busy} disabled={!dirty}>Save changes</Button>
            </SaveBar>
          )}
        </form>
      )}
    </div>
  );
}
