"use client";

import Link from "next/link";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { SECTIONS } from "./sections";

export function SettingsSection({ section }: { section: string }) {
  const { me } = useSession();
  if (me.permissions.settings !== "edit") return <ModulePlaceholder moduleKey="settings" />;

  const { title, heading, text, rows, link } = SECTIONS[section]!;
  const shown = rows;
  return (
    <>
      <PageHeader title={title} />
      <Panel className="pb-4">
        <PanelHeader title={heading} description={text} action={link && <Button variant="secondary" asChild><Link href={link.href}>{link.label}</Link></Button>} />
        {shown.length > 0 && (
          <dl className="space-y-1.5 px-4 pt-3 text-sm">
            {shown.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4"><dt className="text-muted">{label}</dt><dd className="text-right">{value}</dd></div>
            ))}
          </dl>
        )}
      </Panel>
    </>
  );
}
