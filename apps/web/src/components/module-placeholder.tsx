"use client";

import { ALL_NAV, type ModuleKey } from "@/lib/permissions";
import { useSession } from "./session-provider";
import { PageHeader, PageMessage } from "./ui/page";
import { Badge } from "./ui/panel";

/** Shown for modules that are planned but not built yet, and instead of a module the role can't open. */
export function ModulePlaceholder({ moduleKey }: { moduleKey: ModuleKey }) {
  const { me } = useSession();
  const item = ALL_NAV.find((n) => n.key === moduleKey)!;
  const access = me.permissions[moduleKey];

  if (access === "none") {
    return (
      <PageMessage title={`${item.label} isn't part of your role`} href={me.permissions.dashboard === "none" ? "/profile" : "/"} link={me.permissions.dashboard === "none" ? "Your account" : "Go to the dashboard"}>
        Your role is {me.user.roleLabel}. Ask the store owner if you need access to {item.label.toLowerCase()}.
      </PageMessage>
    );
  }

  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader title={item.label} badges={<Badge>Not built yet</Badge>} description={item.summary} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-8 gap-y-2 border-t border-line pt-5 text-sm">
        <dt className="text-muted">Planned for</dt>
        <dd>{item.phase}</dd>
        <dt className="text-muted">Your access</dt>
        <dd>{access === "edit" ? "View and edit" : "View only"}</dd>
      </dl>
    </div>
  );
}
