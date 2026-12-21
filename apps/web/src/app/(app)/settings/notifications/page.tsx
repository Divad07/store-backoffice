"use client";

import Link from "next/link";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { StaffNotifications } from "../staff-notifications";

export default function NotificationsPage() {
  const { me } = useSession();
  if (me.permissions.settings !== "edit") return <ModulePlaceholder moduleKey="settings" />;
  return (
    <>
      <PageHeader title="Notifications" />
      <StaffNotifications />
      <Panel className="pb-4">
        <PanelHeader
          title="Customer emails"
          description="Order confirmations, shipping updates and other emails to customers. Switch each one on and edit its text."
          action={<Button variant="secondary" asChild><Link href="/marketing/templates">Email templates</Link></Button>}
        />
      </Panel>
    </>
  );
}
