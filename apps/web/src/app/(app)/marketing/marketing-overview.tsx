"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Alert } from "@/components/ui/form";
import { Segmented, Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { emailError, type EmailStats } from "@/lib/emails";
import { canView } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { EmailChart } from "./email-chart";
import { MarketingHeading } from "./marketing-heading";

const PERIODS = [{ value: 7, label: "7 days" }, { value: 30, label: "30 days" }, { value: 90, label: "90 days" }] as const;
type Counts = Omit<EmailStats["byKind"][number], "kind" | "name" | "deleted">;

const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");

export function MarketingOverview() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "marketing");
  const [days, setDays] = useState<(typeof PERIODS)[number]["value"]>(30);
  const [stats, setStats] = useState<EmailStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let current = true;
    api<EmailStats>(`/marketing/emails/stats?days=${days}`)
      .then((s) => { if (current) { setStats(s); setError(null); } })
      .catch((e) => { if (current) setError(emailError(e, "The numbers couldn't load. Try again.")); });
    return () => { current = false; };
  }, [days, allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="marketing" />;

  const none: Counts = { waiting: 0, sent: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, complained: 0, failed: 0 };
  const all = (stats?.byKind ?? []).reduce<Counts>((sum, k) => {
    for (const name of Object.keys(sum) as (keyof Counts)[]) sum[name] += k[name];
    return sum;
  }, { ...none });
  const tracking = stats?.mail.tracking ?? false;
  const problems = all.bounced + all.failed + all.complained;

  return (
    <div className="space-y-6">
      <MarketingHeading current="/marketing" actions={<Segmented label="Period" options={PERIODS} value={days} onChange={setDays} />} />
      {error && <Alert tone="error">{error}</Alert>}
      {stats?.mail.driver === "console" && (
        <Alert tone="warning">Test mode: emails are printed in the server logs and don&apos;t reach customers. Connect Resend to send them, as described in the README.</Alert>
      )}
      {stats && stats.mail.driver !== "console" && !tracking && (
        <Alert>Deliveries, opens and clicks aren&apos;t tracked yet. Add the Resend webhook to see them, as described in the README.</Alert>
      )}

      {!stats ? !error && <div role="status" aria-label="Loading numbers" className="space-y-6"><Skeleton className="h-24" /><Skeleton className="h-64" /></div> : (
        <>
          <Panel>
            <dl className="grid grid-cols-2 border-b border-line lg:grid-cols-4 lg:divide-x lg:divide-line">
              <Figure label="Emails sent" value={all.sent.toLocaleString("en")} note={all.waiting ? `${all.waiting.toLocaleString("en")} waiting` : "None waiting"} />
              <Figure label="Delivered" value={tracking ? percent(all.delivered, all.sent) : "–"} note={tracking ? `${all.delivered.toLocaleString("en")} ${all.delivered === 1 ? "email" : "emails"}` : "Not tracked yet"} />
              <Figure label="Opened" value={tracking ? percent(all.opened, all.delivered) : "–"} note={tracking ? "Approximate: some apps open emails automatically" : "Not tracked yet"} />
              <Figure label="Problems" value={problems.toLocaleString("en")} note="Bounced, failed or marked as spam" />
            </dl>
            <PanelHeader title="Emails sent per day" description="Emails to customers about their orders." />
            <div className="px-5 pb-4 pt-3">
              {all.sent ? <EmailChart data={stats.byDay} tracking={tracking} /> : (
                <p className="py-12 text-center text-sm text-muted">
                  No emails sent in this period. <Link href="/marketing/templates" className="font-medium text-primary hover:underline">See which ones are switched on</Link>
                </p>
              )}
            </div>
          </Panel>

          <Panel className="overflow-x-auto">
            <PanelHeader title="By email" />
            <table className="mt-2 w-full min-w-[640px] text-sm">
              <thead className="border-y border-line-soft bg-canvas">
                <tr className="text-left text-xs text-muted">
                  <th scope="col" className="h-8 px-5 font-medium">Email</th>
                  {["Sent", "Delivered", "Opened", "Clicked", "Bounced", "Spam", "Failed"].map((h) => <th key={h} scope="col" className="px-3 text-right font-medium last:pr-5">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {stats.byKind.map((k) => (
                  <tr key={k.kind}>
                    <th scope="row" className="px-5 py-2.5 text-left font-medium"><Link href={`/marketing/emails?kind=${k.kind}`} className="hover:underline">{k.name}</Link>{k.deleted && <span className="font-normal text-muted"> (deleted)</span>}</th>
                    <Cell value={k.sent} />
                    {(["delivered", "opened", "clicked", "bounced", "complained"] as const).map((name) => <Cell key={name} value={tracking ? k[name] : null} />)}
                    <Cell value={k.failed} />
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </>
      )}
    </div>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="px-5 py-4">
      <dt className="text-note text-muted">{label}</dt>
      <dd className="mt-0.5 text-title">{value}</dd>
      <dd className="mt-0.5 text-note text-muted">{note}</dd>
    </div>
  );
}

const Cell = ({ value }: { value: number | null }) => <td className={cn("px-3 py-2.5 text-right last:pr-5", !value && "text-faint")}>{value === null ? "–" : value.toLocaleString("en")}</td>;
