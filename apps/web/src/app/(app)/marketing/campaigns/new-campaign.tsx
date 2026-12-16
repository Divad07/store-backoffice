"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Field, Input, Select } from "@/components/ui/form";
import { api } from "@/lib/api";
import { campaignError, type Campaign, type CampaignSummary } from "@/lib/campaigns";
import type { ListPage } from "@/lib/use-list";

export function NewCampaign({ onCreated, onClose }: { onCreated: (id: string) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [earlier, setEarlier] = useState<CampaignSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Without them you can still start with a blank one.
  useEffect(() => {
    api<ListPage<CampaignSummary>>("/marketing/campaigns?pageSize=50").then((p) => setEarlier(p.items)).catch(() => undefined);
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onCreated((await api<Campaign>("/marketing/campaigns", { method: "POST", json: { name, copyFrom: copyFrom || null } })).id);
    } catch (err) {
      setError(campaignError(err, "The campaign couldn't be created. Try again."));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="New campaign"
      description="Nothing is sent until you choose to."
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="campaign-form" loading={busy} disabled={!name.trim()}>Create campaign</Button>
        </>
      }
    >
      <form id="campaign-form" onSubmit={create} noValidate className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Name" htmlFor="name" required hint="Only staff see it, for example Spring sale."><Input id="name" value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} /></Field>
        {earlier.length > 0 && (
          <Field label="Start with" htmlFor="copy" hint="A copy has the same text and audience.">
            <Select id="copy" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              <option value="">A blank email</option>
              {earlier.map((c) => <option key={c.id} value={c.id}>A copy of {c.name}</option>)}
            </Select>
          </Field>
        )}
      </form>
    </Dialog>
  );
}
