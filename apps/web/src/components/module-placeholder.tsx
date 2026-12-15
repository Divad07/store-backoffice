"use client";

import { ALL_NAV, moduleItem, type ModuleKey } from "@/lib/permissions";
import { useSession } from "./session-provider";
import { PageHeader, PageMessage } from "./ui/page";
import { Badge } from "./ui/panel";

/**
 * Shown for modules that are planned but not built yet, and instead of a module the role can't open.
 * With `href`: for one planned screen of a module, as listed in NAV_GROUPS.
 */
export function ModulePlaceholder({ moduleKey, href }: { moduleKey: ModuleKey; href?: string }) {
  const { me } = useSession();
  const item = moduleItem(moduleKey);
  const screen = ALL_NAV.flatMap((n) => [n, ...(n.children ?? [])]).find((s) => s.planned && s.href === href);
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
      <PageHeader title={screen?.label ?? item.label} badges={<Badge>Not built yet</Badge>} description={screen?.planned ?? item.summary} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-8 gap-y-2 border-t border-line pt-5 text-sm">
        {!screen && (
          <>
            <dt className="text-muted">Planned for</dt>
            <dd>{item.phase}</dd>
          </>
        )}
        <dt className="text-muted">Your access</dt>
        <dd>{access === "edit" ? "View and edit" : "View only"}</dd>
      </dl>
    </div>
  );
}
