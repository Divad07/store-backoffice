"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/feedback";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { PageHeader, PageMessage } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { campaignError, type Campaign, type CampaignSummary } from "@/lib/campaigns";
import { canView } from "@/lib/permissions";
import type { ListPage } from "@/lib/use-list";
import { useUnsavedWarning } from "@/lib/use-unsaved";

const LIST = "/marketing/campaigns";

export function NewCampaign() {
  const { me } = useSession();
  if (!canView(me.permissions, "marketing")) return <ModulePlaceholder moduleKey="marketing" />;
  if (me.permissions.marketing !== "edit") return <PageMessage title="You can't create campaigns" href={LIST} link="Back to campaigns">Your role can look at marketing but not change it. Ask the store owner if you need to.</PageMessage>;
  return <CampaignForm />;
}

function CampaignForm() {
  const router = useRouter();
  const confirm = useConfirm();
  const [name, setName] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [earlier, setEarlier] = useState<CampaignSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = name !== "" || copyFrom !== "";
  useUnsavedWarning(dirty);

  // Without them you can still start with a blank one.
  useEffect(() => {
    api<ListPage<CampaignSummary>>(`${LIST}?pageSize=50`).then((p) => setEarlier(p.items)).catch(() => undefined);
  }, []);

  async function cancel() {
    if (dirty && !(await confirm({ title: "Discard your changes?", text: "What you typed isn't saved yet.", confirm: "Discard", cancel: "Keep editing", danger: true }))) return;
    router.push(LIST);
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { id } = await api<Campaign>(LIST, { method: "POST", json: { name, copyFrom: copyFrom || null } });
      // Replaced, so going back leads to the list and not to an empty form.
      router.replace(`${LIST}/${id}`);
    } catch (err) {
      setError(campaignError(err, "The campaign couldn't be created. Try again."));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="New campaign" description="Nothing is sent until you choose to." />
      {error && <Alert tone="error">{error}</Alert>}
      <form onSubmit={create} noValidate className="flex flex-col gap-4">
        <Panel>
          <PanelHeader title="Details" />
          <div className="space-y-4 p-4 pt-3">
            <Field label="Name" htmlFor="name" required hint="Only staff see it, for example Spring sale."><Input id="name" value={name} maxLength={80} autoComplete="off" autoFocus onChange={(e) => setName(e.target.value)} /></Field>
            {earlier.length > 0 && (
              <Field label="Start with" htmlFor="copy" hint="A copy has the same text and audience.">
                <Select id="copy" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
                  <option value="">A blank email</option>
                  {earlier.map((c) => <option key={c.id} value={c.id}>A copy of {c.name}</option>)}
                </Select>
              </Field>
            )}
          </div>
        </Panel>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={cancel}>Cancel</Button>
          <Button type="submit" loading={busy} disabled={!name.trim()}>Create campaign</Button>
        </div>
      </form>
    </div>
  );
}
