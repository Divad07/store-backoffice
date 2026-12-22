"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page";
import { Panel } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { emailError, SUPPORT_REPLY, toAffiliate, TRIGGERS, type Template, type TemplateSummary, type Trigger } from "@/lib/emails";

export function NewTemplate() {
  const { me } = useSession();
  const canEdit = me.permissions.marketing === "edit";
  const router = useRouter();
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState<Trigger | "">("");
  const [copyFrom, setCopyFrom] = useState("");
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (canEdit) api<TemplateSummary[]>("/marketing/templates").then((all) => setTemplates(all.filter((t) => t.trigger !== "layout" && t.trigger !== SUPPORT_REPLY))).catch((e) => setError(emailError(e, "The emails to copy couldn't load.")));
  }, [canEdit]);

  if (!canEdit) return <ModulePlaceholder moduleKey="marketing" />;

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { key } = await api<Template>("/marketing/templates", { method: "POST", json: { name, trigger, copyFrom: copyFrom || null } });
      router.replace(`/marketing/templates/${key}`);
    } catch (err) {
      setError(emailError(err, "The template couldn't be created. Try again."));
      setBusy(false);
    }
  }

  const others = templates.filter((t) => t.trigger === trigger && t.trigger !== "manual" && t.enabled);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="New email template" description="You write the text in the next step. Nothing is sent until you publish it and switch it on." />
      {error && <Alert tone="error">{error}</Alert>}
      <Panel>
        <form onSubmit={create} className="space-y-4 p-4">
          <Field label="Name" htmlFor="name" required hint="Only staff see it.">
            <Input id="name" value={name} maxLength={80} required autoFocus onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="When to send it" htmlFor="trigger" required hint="You can't change this later, because the fields you can use depend on it.">
            <Select id="trigger" value={trigger} required onChange={(e) => setTrigger(e.target.value as Trigger)}>
              <option value="">Choose</option>
              <optgroup label="To the customer">{Object.entries(TRIGGERS).map(([key, label]) => !toAffiliate(key) && key !== SUPPORT_REPLY && <option key={key} value={key}>{label}</option>)}</optgroup>
              <optgroup label="To the affiliate">{Object.entries(TRIGGERS).map(([key, label]) => toAffiliate(key) && <option key={key} value={key}>{label}</option>)}</optgroup>
            </Select>
          </Field>
          {others.length > 0 && <Alert tone="warning">{others.map((t) => t.name).join(", ")} {others.length === 1 ? "is" : "are"} already sent at this step. {toAffiliate(trigger) ? "Affiliates" : "Customers"} will get every email that is switched on.</Alert>}
          {trigger === "manual" && <Alert>Use these for messages about the customer&apos;s order. For news and offers, write a <Link href="/marketing/campaigns" className="font-medium underline">campaign</Link>: that goes only to customers who agreed, with a way to unsubscribe.</Alert>}
          <Field label="Start with" htmlFor="copy">
            <Select id="copy" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              <option value="">A blank email</option>
              {templates.map((t) => <option key={t.key} value={t.key}>A copy of {t.name}</option>)}
            </Select>
          </Field>
          <Button type="submit" loading={busy} disabled={busy || !name.trim() || !trigger}>Create template</Button>
        </form>
      </Panel>
    </div>
  );
}
