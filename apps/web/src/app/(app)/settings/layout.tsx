"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "@/components/session-provider";
import { moduleItem } from "@/lib/permissions";
import { cn } from "@/lib/utils";

/** Every settings screen: the list of settings in a card on the left, the screen on the right. */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { me } = useSession();
  const pathname = usePathname();
  if (me.permissions.settings === "none") return children;

  const links = [{ label: "Overview", href: "/settings" }, ...(moduleItem("settings").children ?? [])];
  return (
    <div className="flex flex-wrap items-start gap-4">
      <nav aria-label="Settings" className="card flex min-w-0 flex-[1_1_200px] flex-col gap-0.5 p-2 max-lg:flex-row max-lg:overflow-x-auto lg:sticky lg:top-20 lg:max-w-[240px]">
        {links.map((l) => {
          const current = pathname === l.href;
          return (
            <Link
              key={l.href}
              href={l.href}
              aria-current={current ? "page" : undefined}
              className={cn("flex min-h-8 shrink-0 items-center whitespace-nowrap rounded-control px-2.5 text-sm text-ink", current ? "bg-canvas font-semibold" : "font-medium hover:bg-sunken")}
            >
              {l.label}
            </Link>
          );
        })}
      </nav>
      <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-4">{children}</div>
    </div>
  );
}
