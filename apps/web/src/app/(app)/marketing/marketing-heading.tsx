"use client";

import Link from "next/link";
import { useSession } from "@/components/session-provider";
import { Badge } from "@/components/ui/panel";
import { STATUSES, type EmailStatus } from "@/lib/emails";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/marketing", label: "Overview" },
  { href: "/marketing/templates", label: "Email templates" },
  { href: "/marketing/emails", label: "Email log" },
] as const;

/** The title and the links between the marketing screens. */
export function MarketingHeading({ current }: { current: (typeof TABS)[number]["href"] }) {
  const { me } = useSession();
  return (
    <div>
      <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Marketing</h1>
      {me.permissions.marketing !== "edit" && <p className="mt-1 text-sm text-muted">You can look at marketing but not change it.</p>}
      <nav aria-label="Marketing" className="mt-4 flex gap-5 overflow-x-auto border-b border-line">
        {TABS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.href === current ? "page" : undefined}
            className={cn("whitespace-nowrap border-b-2 px-0.5 pb-2.5 pt-1 text-sm font-semibold", t.href === current ? "border-primary text-ink" : "border-transparent text-muted hover:text-ink")}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

export const EmailBadge = ({ value }: { value: EmailStatus }) => <Badge tone={STATUSES[value].tone} className="whitespace-nowrap">{STATUSES[value].label}</Badge>;
