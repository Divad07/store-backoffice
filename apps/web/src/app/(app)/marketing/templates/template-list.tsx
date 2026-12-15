"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { emailError, TRIGGERS, type TemplateSummary, type Trigger } from "@/lib/emails";
import { canView } from "@/lib/permissions";
import { cn, formatDate } from "@/lib/utils";
import { MarketingHeading } from "../marketing-heading";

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
  const groups = [
    { title: "Sent automatically", description: "Once you switch one on, it is sent by itself to customers with an email address.", emails: items?.filter((t) => t.key !== "layout" && t.trigger !== "manual") ?? [] },
    { title: "Sent by staff", description: "Once you switch one on, staff can choose it on an order's page and send it to that customer.", emails: items?.filter((t) => t.trigger === "manual") ?? [] },
  ];

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <MarketingHeading current="/marketing/templates" />
      {canEdit && <div className="flex justify-end"><Button asChild><Link href="/marketing/templates/new"><Plus aria-hidden />New template</Link></Button></div>}
      {error && <Alert tone="error">{error}</Alert>}
      {!items ? !error && <Panel><p className="px-5 py-6 text-sm text-muted">Loading emails…</p></Panel> : (
        <>
          {groups.map((g) => g.emails.length > 0 && (
            <Panel key={g.title}>
              <PanelHeader title={g.title} description={g.description} />
              <ul>
                {g.emails.map((t) => (
                  <li key={t.key} className="flex items-center gap-4 border-t border-line-soft px-5 py-3.5 first:border-t-0">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <Link href={`/marketing/templates/${t.key}`} className="min-w-0 break-words font-semibold hover:underline">{t.name}</Link>
                        {t.hasDraft && <Badge tone="warn">Unpublished draft</Badge>}
                      </p>
                      <p className="text-[13px] text-muted">{TRIGGERS[t.trigger as Trigger]}</p>
                      <p className="text-[13px] text-muted">{inUse(t)}</p>
                    </div>
                    <span aria-hidden className={cn("text-sm", t.enabled ? "font-semibold text-shelf-strong" : "text-muted")}>{t.enabled ? "On" : "Off"}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={t.enabled}
                      aria-label={`Use the ${t.name} email`}
                      disabled={!canEdit || busy !== null || !usable(t)}
                      onClick={() => toggle(t)}
                      className={cn("relative h-6 w-11 shrink-0 rounded-full border transition-colors disabled:opacity-55", t.enabled ? "border-shelf bg-shelf" : "border-faint bg-faint")}
                    >
                      <span className={cn("absolute left-0.5 top-0.5 size-[18px] rounded-full bg-white transition-transform", t.enabled && "translate-x-5")} />
                    </button>
                  </li>
                ))}
            </ul>
          </Panel>
          ))}

          {layout && (
            <Panel className="flex flex-wrap items-center gap-4 px-5 py-4">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <Link href="/marketing/templates/layout" className="font-semibold hover:underline">{layout.name}</Link>
                  {layout.hasDraft && <Badge tone="warn">Unpublished draft</Badge>}
                </p>
                <p className="text-[13px] text-muted">The logo, colours, header and footer around every email. Change it once and all of them follow.</p>
                <p className="text-[13px] text-muted">{inUse(layout)}</p>
              </div>
            </Panel>
          )}
          <p className="text-sm text-muted">Sign-in codes, password resets and staff invites can&apos;t be changed here, so a mistake can&apos;t lock anyone out.</p>
        </>
      )}
    </div>
  );
}

/** One that staff added has nothing to send until it is published. */
const usable = (t: TemplateSummary) => t.builtIn || t.published !== null;
const inUse = ({ published: p, builtIn }: TemplateSummary) => (p ? `Version ${p.number}, published ${formatDate(p.createdAt)}${p.by ? ` by ${p.by}` : ""}` : builtIn ? "Original text" : "Not published yet. Publish it to switch it on");
