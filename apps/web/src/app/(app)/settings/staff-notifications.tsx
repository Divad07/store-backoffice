"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { useToast } from "@/components/ui/feedback";
import { Alert, Switch } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";

const OPTIONS = [
  { key: "notifyNewOrder", label: "Email me when a new order is placed" },
  { key: "notifyLowStock", label: "Email me when a product runs low in stock" },
  { key: "notifyDailySummary", label: "Send a daily summary at 8:00" },
] as const;
type Notifications = Record<(typeof OPTIONS)[number]["key"], boolean>;

/** The emails the signed-in person gets. Each switch is saved straight away. */
export function StaffNotifications() {
  const { me } = useSession();
  const toast = useToast();
  const [on, setOn] = useState<Notifications | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Notifications>("/store-settings/notifications").then(setOn).catch((e: Error) => setError(e.message));
  }, []);

  async function toggle(key: keyof Notifications) {
    if (!on) return;
    setBusy(true);
    setError(null);
    try {
      const next = await api<Notifications>("/store-settings/notifications", { method: "PUT", json: { [key]: !on[key] } });
      setOn(next);
      toast(next[key] ? "Email switched on." : "Email switched off.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <PanelHeader title="Staff notifications" description={`Sent to ${me.user.email}. Only you get these.`} />
      <div className="px-4 pb-2 pt-1.5">
        {error && <Alert tone="error" className="my-2">{error}</Alert>}
        {OPTIONS.map(({ key, label }) => (
          <div key={key} className="flex min-h-11 items-center justify-between gap-4 text-sm">
            <span>{label}</span>
            {on ? <Switch label={label} checked={on[key]} disabled={busy} onChange={() => void toggle(key)} /> : !error && <Skeleton className="h-5 w-9 rounded-full" />}
          </div>
        ))}
      </div>
    </Panel>
  );
}
