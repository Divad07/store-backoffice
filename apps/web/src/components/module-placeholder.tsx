"use client";

import { Lock } from "lucide-react";
import { ALL_NAV, type ModuleKey } from "@/lib/permissions";
import { useSession } from "./session-provider";
import { Badge, Panel } from "./ui/panel";

/** Shown for modules that are planned but not built yet. */
export function ModulePlaceholder({ moduleKey }: { moduleKey: ModuleKey }) {
  const { me } = useSession();
  const item = ALL_NAV.find((n) => n.key === moduleKey)!;
  const access = me.permissions[moduleKey];
  const Icon = item.icon;

  if (access === "none") {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <Lock className="mx-auto size-8 text-faint" aria-hidden />
        <h1 className="mt-4 text-xl font-semibold">{item.label} isn&apos;t part of your role</h1>
        <p className="mt-2 text-muted">As {me.user.roleLabel.toLowerCase()}, you don&apos;t have access to {item.label.toLowerCase()}. Ask the store owner if you need it.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[28px] font-semibold tracking-[-0.02em]">{item.label}</h1>
        <Badge tone={access === "edit" ? "good" : "neutral"}>{access === "edit" ? "You can edit" : "View only"}</Badge>
      </div>
      <Panel className="grid gap-8 p-8 sm:grid-cols-[auto_minmax(0,1fr)] sm:p-10">
        <span className="grid size-14 place-items-center rounded-[var(--radius-panel)] bg-shelf-tint text-shelf">
          <Icon className="size-7" aria-hidden />
        </span>
        <div className="max-w-[62ch]">
          <h2 className="text-lg font-semibold">Not built yet</h2>
          <p className="mt-2 leading-relaxed text-ink-soft">{item.summary}</p>
          <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-muted">Planned for</dt>
            <dd className="font-medium">{item.phase}</dd>
            <dt className="text-muted">Your access</dt>
            <dd className="font-medium">{access === "edit" ? "View and edit" : "View only"}</dd>
          </dl>
        </div>
      </Panel>
    </div>
  );
}
