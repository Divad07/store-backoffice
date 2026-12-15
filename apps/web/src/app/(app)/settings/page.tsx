"use client";

import { ChevronRight, CreditCard, History, KeyRound, Receipt, Store, Truck, UserCog } from "lucide-react";
import Link from "next/link";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { PageHeader } from "@/components/ui/page";
import { Badge, Panel } from "@/components/ui/panel";

const READY = [
  { href: "/settings/store", title: "Store details", text: "Store name, contact details, address, currency and time zone.", icon: Store },
  { href: "/settings/staff", title: "Staff", text: "Invite people, set their role, disable accounts and end their sessions.", icon: UserCog },
  { href: "/settings/roles", title: "Roles and permissions", text: "Choose what each role can view or edit in every module.", icon: KeyRound },
  { href: "/settings/audit-log", title: "Audit log", text: "Every sign-in, sign-out, failed attempt and staff change, with time and device.", icon: History },
];

const LATER = [
  { title: "Shipping zones and rates", text: "Where you ship and what it costs.", icon: Truck },
  { title: "Tax", text: "Tax rates, or Stripe Tax when selling across regions. Owner only.", icon: Receipt },
  { title: "Payments", text: "Connect Stripe or PayPal. Owner only.", icon: CreditCard },
];

export default function SettingsPage() {
  const { me } = useSession();
  if (me.permissions.settings === "none") return <ModulePlaceholder moduleKey="settings" />;

  return (
    <div className="mx-auto max-w-[880px] space-y-6">
      <PageHeader title="Settings" description="How the store is set up, and who can work in the back office." />
      <Panel>
        <ul className="divide-y divide-line-soft">
          {READY.map(({ href, title, text, icon: Icon }) => (
            <li key={href}>
              <Link href={href} className="flex items-center gap-4 px-5 py-3.5 hover:bg-canvas">
                <Icon className="size-[18px] shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-note text-muted">{text}</span>
                </span>
                <ChevronRight className="size-4 text-faint" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Panel>
      <section>
        <h2 className="mb-2.5 text-section">Planned</h2>
        <Panel>
          <ul className="divide-y divide-line-soft">
            {LATER.map(({ title, text, icon: Icon }) => (
              <li key={title} className="flex items-center gap-4 px-5 py-3.5">
                <Icon className="size-[18px] shrink-0 text-faint" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-ink-soft">{title}</span>
                  <span className="block text-note text-muted">{text}</span>
                </span>
                <Badge>Not built yet</Badge>
              </li>
            ))}
          </ul>
        </Panel>
      </section>
    </div>
  );
}
