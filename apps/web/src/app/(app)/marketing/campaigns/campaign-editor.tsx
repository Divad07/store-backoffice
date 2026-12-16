"use client";

import { MoreHorizontal, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input } from "@/components/ui/form";
import { Menu, MenuItem } from "@/components/ui/menu";
import { PageHeader } from "@/components/ui/page";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { campaignError, needsDays, type Audience, type Campaign, type CampaignOptions } from "@/lib/campaigns";
import type { Preview, TemplateText } from "@/lib/emails";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { cn } from "@/lib/utils";
import { EmailTextFields, PreviewPanel } from "../templates/email-text-fields";
import { AudienceFields } from "./audience-fields";
import { SendDialog } from "./send-dialog";

interface Form extends TemplateText { name: string; audience: Audience }
const toForm = ({ name, subject, html, audience }: Campaign): Form => ({ name, subject, html, audience });

export function CampaignEditor({ campaign, options, onChange }: { campaign: Campaign; options: CampaignOptions; onChange: (campaign: Campaign) => void }) {
  const { me } = useSession();
  const canEdit = me.permissions.marketing === "edit";
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const path = `/marketing/campaigns/${campaign.id}`;
  const [form, setForm] = useState<Form>(() => toForm(campaign));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  /** How many get it, or null while that isn't known. */
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState<"save" | "test" | "send" | "delete" | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ text: string; reload?: boolean } | null>(null);
  const messages = useRef<HTMLDivElement>(null);

  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(campaign));
  useUnsavedWarning(dirty);

  // Both follow shortly after typing stops.
  const { subject, html, audience } = form;
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      api<Preview>("/marketing/campaigns/preview", { method: "POST", json: { subject, html } })
        .then((p) => { if (current) { setPreview(p); setPreviewError(null); } })
        .catch((e) => { if (current) setPreviewError(campaignError(e, "The preview couldn't load.")); });
    }, 350);
    return () => { current = false; clearTimeout(timer); };
  }, [subject, html]);
  useEffect(() => {
    setCount(null);
    if (needsDays(audience.orders) && !audience.days) return;
    let current = true;
    const timer = setTimeout(() => {
      api<{ count: number }>("/marketing/campaigns/audience", { method: "POST", json: audience }).then((a) => { if (current) setCount(a.count); }).catch(() => undefined);
    }, 350);
    return () => { current = false; clearTimeout(timer); };
  }, [audience]);

  const change = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  function fail(err: unknown) {
    setError({ text: campaignError(err, "That didn't work. Try again."), reload: err instanceof ApiError && err.code === "CAMPAIGN_CHANGED" });
    messages.current?.scrollIntoView({ block: "center" });
  }

  /** Null when it couldn't be saved; then the message is on the screen. */
  async function save(): Promise<Campaign | null> {
    try {
      const saved = await api<Campaign>(path, { method: "PUT", json: { ...form, editedAt: campaign.editedAt } });
      onChange(saved);
      setForm(toForm(saved));
      return saved;
    } catch (err) {
      fail(err);
      return null;
    }
  }

  async function run(action: "save" | "test" | "send") {
    setBusy(action);
    setError(null);
    if (action === "test") {
      try {
        const { to } = await api<{ to: string }>("/marketing/campaigns/test", { method: "POST", json: { subject, html } });
        toast(`Test email sent to ${to}.`);
      } catch (err) {
        fail(err);
      }
    } else if (!dirty || (await save())) {
      // What is sent is always what was saved.
      if (action === "send") setSending(true);
      else toast("Draft saved.");
    }
    setBusy(null);
  }

  async function remove() {
    if (!(await confirm({ title: `Delete ${campaign.name}?`, text: "This can't be undone.", confirm: "Delete campaign", danger: true }))) return;
    setBusy("delete");
    setError(null);
    try {
      await api(path, { method: "DELETE" });
      toast("Campaign deleted.");
      router.replace("/marketing/campaigns");
    } catch (err) {
      fail(err);
      setBusy(null);
    }
  }

  const problems = preview?.problems ?? [];

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        title={campaign.name}
        badges={<><Badge dot>Draft</Badge>{!canEdit && <Badge>View only</Badge>}</>}
        actions={canEdit && (
          <Menu trigger={<Button type="button" variant="secondary" size="icon" className="size-9" disabled={busy !== null} aria-label="More actions"><MoreHorizontal aria-hidden /></Button>}>
            <MenuItem danger onSelect={remove}><Trash2 aria-hidden />Delete campaign</MenuItem>
          </Menu>
        )}
      />

      <div ref={messages} className="empty:hidden">
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
      </div>
      {!options.hasAddress && (
        <Alert tone="warning">
          Add your store&apos;s address before you send this. Many countries require one in marketing emails, and the layout shows it at the bottom.{" "}
          {me.permissions.settings === "edit" ? <Link href="/settings/store" className="font-medium underline">Store details</Link> : "The store owner can do that in Settings."}
        </Alert>
      )}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
        <div className="min-w-0 space-y-6">
          <Panel>
            <PanelHeader title="Audience" description="Only customers who agreed to receive campaigns." />
            <fieldset disabled={!canEdit} className="space-y-4 p-5 pt-3">
              <AudienceFields audience={audience} tags={options.tags} onChange={(next) => change({ audience: next })} />
              <p aria-live="polite" className="text-sm">
                {count === null ? <span className="text-muted">{needsDays(audience.orders) && !audience.days ? "Enter the number of days." : "Counting customers…"}</span> : <><span className="font-medium">{count.toLocaleString("en")} {count === 1 ? "customer" : "customers"}</span> <span className="text-muted">of the {options.subscribed.toLocaleString("en")} who agreed</span></>}
              </p>
              <Field label="Campaign name" htmlFor="name" required hint="Only staff see it."><Input id="name" value={form.name} maxLength={80} autoComplete="off" onChange={(e) => change({ name: e.target.value })} /></Field>
            </fieldset>
          </Panel>
          <EmailTextFields text={form} fields={campaign.fields} canEdit={canEdit} onChange={change} />
        </div>
        <div className="min-w-0 space-y-6 xl:sticky xl:top-20">
          <PreviewPanel sample="customer" before="sending" preview={preview} error={previewError} problems={problems} />
        </div>
      </div>

      {canEdit && (
        <div className={cn("z-20 flex flex-wrap items-center gap-3 rounded-panel border bg-surface px-4 py-2.5 sm:sticky sm:bottom-4", dirty ? "border-line-strong sm:shadow-overlay" : "border-line")}>
          <p className="min-w-0 text-note text-muted">
            {dirty ? "Unsaved changes" : "Draft saved, not sent"}
            {problems.length > 0 && <span className="block font-medium text-warning">{problems.length === 1 ? "1 thing" : `${problems.length} things`} to fix before sending, see the preview</span>}
          </p>
          <div className="ml-auto flex flex-wrap gap-2">
            {dirty && <Button type="button" variant="ghost" disabled={busy !== null} onClick={() => { setForm(toForm(campaign)); setError(null); }}>Undo changes</Button>}
            <Button type="button" variant="secondary" loading={busy === "test"} disabled={busy !== null || problems.length > 0} onClick={() => run("test")}>Send me a test</Button>
            <Button type="button" variant="secondary" loading={busy === "save"} disabled={busy !== null || !dirty} onClick={() => run("save")}>Save draft</Button>
            <Button type="button" loading={busy === "send"} disabled={busy !== null || !preview || problems.length > 0 || count === null} onClick={() => run("send")}>Send or schedule</Button>
          </div>
        </div>
      )}

      {sending && count !== null && <SendDialog campaign={campaign} count={count} testMode={options.mail.driver === "console"} onClose={() => setSending(false)} onSent={onChange} />}
    </div>
  );
}
