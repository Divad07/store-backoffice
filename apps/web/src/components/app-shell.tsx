"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, LogOut, Menu, PanelLeftClose, PanelLeftOpen, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ALL_NAV, NAV_GROUPS, canView, type NavItem } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { useSession } from "./session-provider";
import { StoreMark } from "./store-mark";
import { Button } from "./ui/button";

const SIDEBAR_KEY = "backoffice.sidebar";

function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { me } = useSession();
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  // Large screens: the sidebar can be hidden; the choice is remembered in this browser.
  const [sidebarHidden, setSidebarHidden] = useState(false);

  useEffect(() => setNavOpen(false), [pathname]);
  useEffect(() => setSidebarHidden(localStorage.getItem(SIDEBAR_KEY) === "hidden"), []);

  function toggleSidebar() {
    setSidebarHidden((hidden) => {
      localStorage.setItem(SIDEBAR_KEY, hidden ? "shown" : "hidden");
      return !hidden;
    });
  }

  const current = ALL_NAV.find((n) => (n.href === "/" ? pathname === "/" : pathname.startsWith(n.href)));
  const pageTitle = pathname.startsWith("/profile") ? "Your account" : current?.label ?? "Back office";

  return (
    <div className={cn("min-h-screen lg:grid", sidebarHidden ? "lg:grid-cols-[minmax(0,1fr)]" : "lg:grid-cols-[248px_minmax(0,1fr)]")}>
      {/* Sidebar */}
      <aside
        id="app-sidebar"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col bg-ink text-white transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
          navOpen ? "translate-x-0" : "-translate-x-full",
          sidebarHidden && "lg:hidden",
        )}
        aria-label="Back office navigation"
      >
        <div className="flex h-16 items-center gap-3 px-5">
          <StoreMark />
          <span className="truncate text-[15px] font-semibold tracking-tight">{me.storeName}</span>
          <button className="ml-auto rounded p-1 text-white/60 hover:text-white lg:hidden" onClick={() => setNavOpen(false)} aria-label="Close menu">
            <X className="size-5" />
          </button>
          <button
            className="ml-auto hidden rounded p-1 text-white/60 hover:bg-white/[0.08] hover:text-white lg:inline-flex"
            onClick={toggleSidebar}
            aria-controls="app-sidebar"
            aria-expanded={true}
            aria-label="Hide sidebar"
            title="Hide sidebar"
          >
            <PanelLeftClose className="size-5" />
          </button>
        </div>
        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
          {NAV_GROUPS.map((group) => {
            const items = group.items.filter((i) => canView(me.permissions, i.key));
            if (!items.length) return null;
            return (
              <div key={group.label}>
                <p className="px-3 pb-1.5 text-xs font-medium text-white/40">{group.label}</p>
                <ul className="space-y-0.5">
                  {items.map((item) => <NavEntry key={item.key} item={item} viewOnly={me.permissions[item.key] === "view" && item.key !== "dashboard" && item.key !== "reports"} />)}
                </ul>
              </div>
            );
          })}
        </nav>
        <div className="border-t border-white/10 p-4">
          <Link href="/profile" className="flex items-center gap-3 rounded-[var(--radius-control)] p-1.5 hover:bg-white/[0.05]">
            <span className="grid size-8 place-items-center rounded-full bg-white/12 text-xs font-semibold">{initials(me.user.name)}</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{me.user.name}</span>
              <span className="block truncate text-xs text-white/45">{me.user.roleLabel}</span>
            </span>
          </Link>
        </div>
      </aside>
      {navOpen && <div className="fixed inset-0 z-30 bg-ink/40 lg:hidden" onClick={() => setNavOpen(false)} aria-hidden />}

      {/* Main column */}
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-canvas/90 px-4 backdrop-blur sm:px-8">
          <button className="-ml-1 rounded p-1.5 text-ink-soft hover:bg-line-soft lg:hidden" onClick={() => setNavOpen(true)} aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          {sidebarHidden && (
            <button
              className="-ml-1.5 hidden rounded p-1.5 text-ink-soft hover:bg-line-soft hover:text-ink lg:inline-flex"
              onClick={toggleSidebar}
              aria-controls="app-sidebar"
              aria-expanded={false}
              aria-label="Show sidebar"
              title="Show sidebar"
            >
              <PanelLeftOpen className="size-5" />
            </button>
          )}
          <p className="truncate text-[15px] font-semibold">{pageTitle}</p>
          <div className="ml-auto flex items-center gap-2">
            <UserMenu />
            <LogoutButton />
          </div>
        </header>
        <main className="px-4 py-6 sm:px-8 sm:py-8">{children}</main>
      </div>
    </div>
  );
}

const isUnder = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** A sidebar link. One with sub-items opens when you go there, and can be opened or closed with its arrow. */
function NavEntry({ item, viewOnly }: { item: NavItem; viewOnly: boolean }) {
  const pathname = usePathname();
  const active = item.href === "/" ? pathname === "/" : isUnder(pathname, item.href);
  const [open, setOpen] = useState(active);
  useEffect(() => setOpen(active), [active]);
  // The closest match: a product's page belongs to Products, the category page only to Categories.
  const child = item.children?.filter((c) => isUnder(pathname, c.href)).sort((a, b) => b.href.length - a.href.length)[0];
  const highlighted = active && !(child && open);
  const Icon = item.icon;

  return (
    <li>
      <div className="relative">
        <Link
          href={item.href}
          aria-current={active && !child ? "page" : undefined}
          className={cn(
            "group flex items-center gap-3 rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium",
            item.children && "pr-10",
            highlighted && "bg-white/[0.09]",
            active ? "text-white" : "text-white/65 hover:bg-white/[0.05] hover:text-white",
          )}
        >
          <Icon className={cn("size-[18px]", active ? "text-[#7fc4ae]" : "text-white/40 group-hover:text-white/70")} aria-hidden />
          {item.label}
          {viewOnly && <span className="ml-auto text-[11px] text-white/35">view only</span>}
        </Link>
        {item.children && (
          <button
            type="button"
            className="absolute right-1 top-1 grid size-7 place-items-center rounded text-white/45 hover:bg-white/[0.08] hover:text-white"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls={`nav-${item.key}`}
            aria-label={`${item.label} submenu`}
          >
            <ChevronDown className={cn("size-4 transition-transform", !open && "-rotate-90")} aria-hidden />
          </button>
        )}
      </div>
      {item.children && (
        <ul id={`nav-${item.key}`} hidden={!open} className="ml-[21px] mt-0.5 space-y-0.5 border-l border-white/10 pl-3">
          {item.children.map((c) => (
            <li key={c.href}>
              <Link
                href={c.href}
                aria-current={c === child ? "page" : undefined}
                className={cn(
                  "block rounded-[var(--radius-control)] px-3 py-1.5 text-[13px] font-medium",
                  c === child ? "bg-white/[0.09] text-white" : "text-white/60 hover:bg-white/[0.05] hover:text-white",
                )}
              >
                {c.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function LogoutButton() {
  const { signOut } = useSession();
  const [busy, setBusy] = useState(false);
  return (
    <Button variant="secondary" size="sm" loading={busy} onClick={() => { setBusy(true); void signOut(); }}>
      {!busy && <LogOut aria-hidden />}
      Log out
    </Button>
  );
}

function UserMenu() {
  const { me, signOut } = useSession();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="hidden items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-sm hover:bg-line-soft sm:flex">
        <span className="grid size-7 place-items-center rounded-full bg-shelf text-[11px] font-semibold text-white">{initials(me.user.name)}</span>
        <span className="max-w-[160px] truncate font-medium">{me.user.name}</span>
        <ChevronDown className="size-4 text-muted" aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-50 w-64 rounded-[var(--radius-panel)] border border-line bg-surface p-1.5 text-sm shadow-[0_8px_24px_-12px_rgba(22,32,42,0.35)]">
          <div className="px-2.5 py-2">
            <p className="truncate font-semibold">{me.user.name}</p>
            <p className="truncate text-[13px] text-muted">{me.user.email}</p>
            <p className="mt-1 text-[13px] text-muted">{me.user.roleLabel}</p>
          </div>
          <DropdownMenu.Separator className="my-1 h-px bg-line-soft" />
          <DropdownMenu.Item asChild>
            <Link href="/profile" className="flex items-center gap-2 rounded px-2.5 py-2 outline-none data-[highlighted]:bg-canvas">
              <ShieldCheck className="size-4 text-muted" aria-hidden />
              Sign-in and sessions
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item onSelect={() => void signOut()} className="flex cursor-pointer items-center gap-2 rounded px-2.5 py-2 outline-none data-[highlighted]:bg-canvas">
            <LogOut className="size-4 text-muted" aria-hidden />
            Log out
          </DropdownMenu.Item>
          <DropdownMenu.Item onSelect={() => void authLogoutEverywhere()} className="flex cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-danger outline-none data-[highlighted]:bg-danger-tint">
            <LogOut className="size-4" aria-hidden />
            Log out everywhere
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

async function authLogoutEverywhere() {
  const { authClient } = await import("@/lib/auth-client");
  await authClient.revokeSessions().catch(() => undefined);
  window.location.assign("/login?reason=signed-out");
}
