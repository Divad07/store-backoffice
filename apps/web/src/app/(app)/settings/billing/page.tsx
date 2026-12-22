"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
import { PageHeader, Skeleton } from "@/components/ui/page";
import { Badge, Panel, PanelHeader, type BadgeTone } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";

interface Services {
  email: { provider: "resend" | "console"; ready: boolean; from: string; campaignFrom: string; tracking: boolean; failedLastWeek: number; waiting: number };
  ai: { ready: boolean; model: string; dailyLimit: number; usedToday: number };
  sms: { provider: string };
}
type Result = { ok: true; detail: string } | { ok: false; detail: string };

const count = (n: number, one: string, many: string) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/**
 * Settings → Billing. The back office charges nothing; the services it uses bill the store directly. This says which are set up and lets
 * the owner try them. Keys are set in the server's .env: the screen only learns whether they are there.
 */
export default function BillingSettingsPage() {
  const { me } = useSession();
  const allowed = me.permissions.settings === "edit";
  const [data, setData] = useState<Services | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState<"email" | "ai" | null>(null);
  const [results, setResults] = useState<{ email?: Result; ai?: Result }>({});

  useEffect(() => {
    if (!allowed) return;
    api<Services>("/services").then(setData).catch((e: Error) => setError(e.message));
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="settings" />;

  async function test(which: "email" | "ai") {
    setTesting(which);
    try {
      const res = await api<{ ok: boolean; message?: string; to?: string; provider?: string; model?: string }>(`/services/${which}/test`, { method: "POST" });
      const detail = res.ok
        ? which === "ai" ? `The AI answered (${res.model}).` : res.provider === "console" ? `Printed in the API's logs for ${res.to}: nothing was sent.` : `Sent to ${res.to}. Check your inbox.`
        : res.message ?? "It didn't work.";
      setResults((r) => ({ ...r, [which]: { ok: res.ok, detail } }));
    } catch (err) {
      setResults((r) => ({ ...r, [which]: { ok: false, detail: err instanceof ApiError ? err.message : "The test couldn't run. Try again." } }));
    } finally {
      setTesting(null);
    }
  }

  const outcome = (r?: Result) => r && <Alert tone={r.ok ? "success" : "error"} className="mx-4 mb-4">{r.detail}</Alert>;
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-4"><dt className="text-muted">{label}</dt><dd className="min-w-0 break-words text-right">{value}</dd></div>
  );
  const status = (tone: BadgeTone, text: string) => <Badge dot tone={tone}>{text}</Badge>;

  return (
    <>
      <PageHeader title="Billing" description="The back office doesn't charge you. The services it uses bill you directly, on your own accounts with them." />
      {error && <Alert tone="error">The services couldn&apos;t load: {error}</Alert>}
      {!data ? (
        !error && (
          <div role="status" aria-label="Loading services" className="space-y-4">
            <Skeleton className="h-40" />
            <Skeleton className="h-32" />
          </div>
        )
      ) : (
        <>
          <Panel>
            <PanelHeader
              title="Emails · Resend"
              description="Order emails, campaigns, support replies, invites and sign-in codes."
              action={
                data.email.provider === "console" ? status("info", "Printed in the logs")
                  : data.email.ready ? status("good", "Sending") : status("bad", "No API key")
              }
            />
            <dl className="space-y-1.5 p-4 pt-3 text-sm">
              {row("Sent from", data.email.from)}
              {data.email.campaignFrom !== data.email.from && row("Campaigns sent from", data.email.campaignFrom)}
              {data.email.provider === "resend" && row("Delivery tracking", data.email.tracking ? "On" : "Off: no webhook secret")}
              {row("Waiting to be sent", count(data.email.waiting, "email", "emails"))}
              {row("Failed or bounced, last 7 days", data.email.failedLastWeek ? <Link href="/marketing/emails" className="font-medium text-primary hover:underline">{count(data.email.failedLastWeek, "email", "emails")}</Link> : "None")}
            </dl>
            {data.email.provider === "console" && <p className="px-4 pb-3 text-note text-muted">Nothing goes to customers: MAIL_DRIVER is console, so emails are printed in the API&apos;s logs. Set MAIL_DRIVER=resend and RESEND_API_KEY to send them.</p>}
            <div className="px-4 pb-4">
              <Button type="button" variant="secondary" loading={testing === "email"} disabled={testing !== null} onClick={() => void test("email")}>Send a test email to {me.user.email}</Button>
            </div>
            {outcome(results.email)}
          </Panel>

          <Panel>
            <PanelHeader
              title="Writing with AI · Google Gemini"
              description="Product descriptions and SEO text on the product form."
              action={data.ai.ready ? status("good", "Connected") : status("subdued", "Not connected")}
            />
            <dl className="space-y-1.5 p-4 pt-3 text-sm">
              {row("Model", data.ai.model)}
              {row("Used in the last 24 hours", `${data.ai.usedToday.toLocaleString("en")} of ${data.ai.dailyLimit.toLocaleString("en")} texts`)}
            </dl>
            {!data.ai.ready && <p className="px-4 pb-3 text-note text-muted">Without GEMINI_API_KEY, the product form shows a marked example instead of the AI&apos;s text.</p>}
            {data.ai.ready && (
              <div className="px-4 pb-4">
                <Button type="button" variant="secondary" loading={testing === "ai"} disabled={testing !== null} onClick={() => void test("ai")}>Try the AI</Button>
              </div>
            )}
            {outcome(results.ai)}
          </Panel>

          <Panel className="pb-4">
            <PanelHeader title="Text messages" description="Sign-in codes for staff who choose text messages for two-step sign-in." action={status("info", "Printed in the logs")} />
            <p className="px-4 pt-3 text-sm text-ink-soft">No text message provider is connected yet, so codes are printed in the API&apos;s logs.</p>
          </Panel>

          <p className="text-note text-muted">Keys and addresses are set in the server&apos;s .env and take effect when the API restarts. This screen never shows them.</p>
        </>
      )}
    </>
  );
}
