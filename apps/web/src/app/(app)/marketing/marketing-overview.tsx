"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Alert } from "@/components/ui/form";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { emailError, type EmailStats } from "@/lib/emails";
import { canView } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { EmailChart } from "./email-chart";
import { MarketingHeading } from "./marketing-heading";

const PERIODS = [7, 30, 90];
type Counts = Omit<EmailStats["byKind"][number], "kind" | "name" | "deleted">;

const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");

export function MarketingOverview() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "marketing");
  const [days, setDays] = useState(30);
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
    <div className="mx-auto max-w-[1180px] space-y-6">
      <MarketingHeading current="/marketing" />
      {error && <Alert tone="error">{error}</Alert>}
      {stats?.mail.driver === "console" && (
        <Alert tone="warning">Test mode: emails are printed in the server logs and don&apos;t reach customers. Connect Resend to send them, as described in the README.</Alert>
      )}
      {stats && stats.mail.driver !== "console" && !tracking && (
        <Alert>Deliveries, opens and clicks aren&apos;t tracked yet. Add the Resend webhook to see them, as described in the README.</Alert>
      )}

      {!stats ? !error && <Panel><p className="px-5 py-6 text-sm text-muted">Loading numbers…</p></Panel> : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Emails about orders</h2>
            <div role="group" aria-label="Period" className="flex rounded-[var(--radius-control)] border border-line bg-surface p-0.5">
              {PERIODS.map((n) => (
                <button key={n} type="button" aria-pressed={n === days} onClick={() => setDays(n)} className={cn("h-8 rounded-[4px] px-3 text-sm font-semibold", n === days ? "bg-shelf-tint text-shelf-strong" : "text-muted hover:text-ink")}>{n} days</button>
              ))}
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Tile label="Sent" value={all.sent.toLocaleString("en")} note={all.waiting ? `${all.waiting.toLocaleString("en")} waiting` : "None waiting"} />
            <Tile label="Delivered" value={tracking ? percent(all.delivered, all.sent) : "–"} note={tracking ? `${all.delivered.toLocaleString("en")} ${all.delivered === 1 ? "email" : "emails"}` : "Not tracked yet"} />
            <Tile label="Opened" value={tracking ? percent(all.opened, all.delivered) : "–"} note={tracking ? "Approximate: some apps open emails automatically" : "Not tracked yet"} />
            <Tile label="Problems" value={problems.toLocaleString("en")} note="Bounced, failed or marked as spam" />
          </dl>

          <Panel>
            <PanelHeader title="Emails sent per day" />
            <div className="px-3 pb-3 pt-4 sm:px-5">
              {all.sent ? <EmailChart data={stats.byDay} tracking={tracking} /> : (
                <p className="py-12 text-center text-sm text-muted">
                  No emails sent in this period. <Link href="/marketing/templates" className="font-semibold text-shelf hover:underline">See which ones are switched on</Link>
                </p>
              )}
            </div>
          </Panel>

          <Panel className="overflow-x-auto">
            <PanelHeader title="By email" />
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-[13px] text-muted">
                  <th scope="col" className="px-5 py-2.5 font-medium">Email</th>
                  {["Sent", "Delivered", "Opened", "Clicked", "Bounced", "Spam", "Failed"].map((h) => <th key={h} scope="col" className="px-3 py-2.5 text-right font-medium last:pr-5">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {stats.byKind.map((k) => (
                  <tr key={k.kind} className="border-t border-line-soft">
                    <th scope="row" className="px-5 py-2.5 text-left font-semibold"><Link href={`/marketing/emails?kind=${k.kind}`} className="hover:underline">{k.name}</Link>{k.deleted && <span className="font-normal text-muted"> (deleted)</span>}</th>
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

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <Panel className="p-4 sm:p-5">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-1 text-[28px] font-semibold leading-tight tracking-[-0.02em]">{value}</dd>
      <dd className="mt-1 text-[13px] text-muted">{note}</dd>
    </Panel>
  );
}

const Cell = ({ value }: { value: number | null }) => <td className={cn("px-3 py-2.5 text-right last:pr-5", !value && "text-faint")}>{value === null ? "–" : value.toLocaleString("en")}</td>;
