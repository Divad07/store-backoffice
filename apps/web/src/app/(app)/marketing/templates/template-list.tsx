"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Switch } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/page";
import { Badge, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { emailError, SUPPORT_REPLY, toAffiliate, TRIGGERS, type TemplateSummary, type Trigger } from "@/lib/emails";
import { canView } from "@/lib/permissions";
import { formatDate } from "@/lib/utils";
import { EmailTabs, MarketingHeading } from "../marketing-heading";

export function TemplateList() {
  const { me } = useSession();
  const allowed = canView(me.permissions, "marketing");
  const canEdit = me.permissions.marketing === "edit";
  const [items, setItems] = useState<TemplateSummary[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (allowed) api<TemplateSummary[]>("/marketing/templates").then(setItems).catch((e) => setError(emailError(e, "The emails couldn't load. Try again.")));
  }, [allowed]);

  if (!allowed) return <ModulePlaceholder moduleKey="marketing" />;

  async function toggle(t: TemplateSummary) {
    setBusy(t.key);
    setError(null);
    try {
      const { enabled } = await api<{ enabled: boolean }>(`/marketing/templates/${t.key}/enabled`, { method: "PUT", json: { enabled: !t.enabled } });
      setItems((list) => list && list.map((x) => (x.key === t.key ? { ...x, enabled } : x)));
    } catch (err) {
      setError(emailError(err, "That didn't work. Try again."));
    }
    setBusy(null);
  }

  const layout = items?.find((t) => t.key === "layout");
  const supportReply = items?.find((t) => t.trigger === SUPPORT_REPLY);
  const groups = [
    { title: "Sent automatically", description: "Once you switch one on, it is sent by itself to customers with an email address.", emails: items?.filter((t) => t.key !== "layout" && t.trigger !== "manual" && t.trigger !== SUPPORT_REPLY && !toAffiliate(t.trigger)) ?? [] },
    { title: "Sent by staff", description: "Once you switch one on, staff can choose it on an order's page and send it to that customer.", emails: items?.filter((t) => t.trigger === "manual") ?? [] },
    { title: "To affiliates", description: "Once you switch one on, it is sent by itself to the affiliate it is about.", emails: items?.filter((t) => toAffiliate(t.trigger)) ?? [] },
  ];

  return (
    <div className="flex flex-col gap-4">
      <MarketingHeading title="Emails" actions={canEdit && <Button asChild><Link href="/marketing/templates/new"><Plus aria-hidden />New template</Link></Button>} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="list-card">
        <EmailTabs />
        {!items ? !error && <div role="status" aria-label="Loading emails" className="space-y-3 p-4">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-14" />)}</div> : (
          <>
            {groups.map((g) => g.emails.length > 0 && (
              <section key={g.title} className="border-t border-line first-of-type:border-t-0">
                <PanelHeader title={g.title} description={g.description} />
                <ul className="mt-3 divide-y divide-line-soft border-t border-line">
                  {g.emails.map((t) => (
                    <li key={t.key} className="flex items-center gap-4 px-4 py-2.5">
                      <div className="grid min-w-0 flex-1 gap-x-6 text-sm lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] lg:items-center">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2">
                            <Link href={`/marketing/templates/${t.key}`} className="min-w-0 break-words font-medium hover:underline">{t.name}</Link>
                            {t.hasDraft && <Badge tone="warn">Unpublished draft</Badge>}
                          </p>
                          <p className="text-note text-muted">{TRIGGERS[t.trigger as Trigger]}</p>
                        </div>
                        <p className="text-note text-muted">{inUse(t)}</p>
                      </div>
                      <span aria-hidden className="w-6 text-right text-note text-muted">{t.enabled ? "On" : "Off"}</span>
                      <Switch label={`Use the ${t.name} email`} checked={t.enabled} disabled={!canEdit || busy !== null || !usable(t)} onChange={() => toggle(t)} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}

            {supportReply && (
              <section className="border-t border-line">
                <PanelHeader title="Support replies" description="Always on. Staff write each reply on the ticket; this is the greeting, sign-off and subject around it." />
                <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-line px-4 py-3 text-sm">
                  <Link href={`/marketing/templates/${supportReply.key}`} className="font-medium hover:underline">{supportReply.name}</Link>
                  {supportReply.hasDraft && <Badge tone="warn">Unpublished draft</Badge>}
                  <span className="text-note text-muted">{inUse(supportReply)}</span>
                </div>
              </section>
            )}

            {layout && (
              <section className="border-t border-line">
                <PanelHeader title="Around every email" description="The logo, colours, header and footer. Change it once and all emails follow." />
                <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-line px-4 py-3 text-sm">
                  <Link href="/marketing/templates/layout" className="font-medium hover:underline">{layout.name}</Link>
                  {layout.hasDraft && <Badge tone="warn">Unpublished draft</Badge>}
                  <span className="text-note text-muted">{inUse(layout)}</span>
                </div>
              </section>
            )}
          </>
        )}
      </div>
      {items && <p className="text-sm text-muted">Sign-in codes, password resets and staff invites can&apos;t be changed here, so a mistake can&apos;t lock anyone out.</p>}
    </div>
  );
}

/** One that staff added has nothing to send until it is published. */
const usable = (t: TemplateSummary) => t.builtIn || t.published !== null;
const inUse = ({ published: p, builtIn }: TemplateSummary) => (p ? `Version ${p.number}, published ${formatDate(p.createdAt)}${p.by ? ` by ${p.by}` : ""}` : builtIn ? "Original text" : "Not published yet. Publish it to switch it on");
