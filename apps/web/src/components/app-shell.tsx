"use client";

import { Bell, ChevronDown, Eye, LogOut, Menu as MenuIcon, Search, UserRound, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api, WORK_CHANGED } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { CHANNEL_NAV, NAV_GROUPS, canView, type ModuleKey, type NavItem, type Permissions } from "@/lib/permissions";
import type { ListPage } from "@/lib/use-list";
import { cn } from "@/lib/utils";
import { GlobalSearch } from "./global-search";
import { useSession } from "./session-provider";
import { StoreMark } from "./store-mark";
import { Menu, MenuItem, MenuSeparator } from "./ui/menu";
import { navTrail } from "./ui/page";

const topIcon = "grid size-9 shrink-0 place-items-center rounded-control text-white/85 hover:bg-ink hover:text-white";

/**
 * Top bar 56 px, #1A1A1A: logo, search (max 560, centred) and the account.
 * Sidebar 240 px, #EBEBEB. Content up to 1000 px wide, centred, padded 24 / 28 / 40.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { me } = useSession();
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const waiting = useWaiting(me.permissions, pathname);

  useEffect(() => setNavOpen(false), [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        // Not on top of a dialog that is asking for something.
        if (!document.querySelector("dialog[open]")) setSearching(true);
      }
      if (e.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Settings sits at the foot of the sidebar; everything else is one list, in the plan's order.
  const visible = NAV_GROUPS.flatMap((g) => g.items).filter((i) => canView(me.permissions, i.key));
  const main = visible.filter((i) => i.key !== "settings");
  const channels = CHANNEL_NAV.filter((i) => canView(me.permissions, i.key));
  const foot = visible.filter((i) => i.key === "settings");
  const viewOnly = (item: NavItem) => me.permissions[item.key] === "view" && item.key !== "dashboard" && item.key !== "reports";

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow-overlay">Skip to content</a>

      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 bg-topbar px-2.5 text-white sm:gap-4 sm:px-3.5">
        <button type="button" className={cn(topIcon, "lg:hidden")} onClick={() => setNavOpen(true)} aria-label="Open menu" aria-expanded={navOpen} aria-controls="app-sidebar"><MenuIcon className="size-5" aria-hidden /></button>
        <Link href="/" className="flex shrink-0 items-center gap-[9px] rounded-control" aria-label={`${me.storeName}, home`}>
          <StoreMark />
          <span className="max-w-40 truncate text-base font-bold tracking-[0.02em] max-sm:hidden">{me.storeName}</span>
        </Link>
        <button
          type="button"
          onClick={() => setSearching(true)}
          aria-label="Search the back office"
          aria-keyshortcuts="Control+K Meta+K"
          className="mx-auto flex h-[34px] min-w-0 flex-1 items-center gap-2 rounded-[10px] border border-[#4a4a4a] bg-ink px-2.5 text-sm text-[#b5b5b5] hover:border-[#616161] hover:text-white sm:max-w-[560px]"
        >
          <Search className="size-4 shrink-0" aria-hidden />
          <span className="truncate">Search</span>
          <kbd className="ml-auto rounded-[5px] bg-[#4a4a4a] px-1.5 py-px font-sans text-[11px] text-line max-sm:hidden">Ctrl K</kbd>
        </button>
        <NotificationsMenu />
        <AccountMenu />
      </header>

      <div className="min-h-[calc(100vh-56px)] lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside
          id="app-sidebar"
          className={cn(
            "fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col bg-nav transition-transform lg:sticky lg:top-14 lg:z-auto lg:h-[calc(100vh-56px)] lg:w-auto lg:translate-x-0",
            navOpen ? "translate-x-0 shadow-overlay" : "-translate-x-full max-lg:invisible",
          )}
          aria-label="Back office navigation"
        >
          <div className="flex h-14 shrink-0 items-center gap-2.5 bg-topbar px-3.5 text-white lg:hidden">
            <StoreMark />
            <span className="min-w-0 truncate text-base font-bold tracking-[0.02em]">{me.storeName}</span>
            <button type="button" className={cn(topIcon, "ml-auto")} onClick={() => setNavOpen(false)} aria-label="Close menu"><X className="size-5" aria-hidden /></button>
          </div>
          <nav className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 py-3" aria-label="Modules">
            <ul className="space-y-0.5">
              {main.map((item) => <NavEntry key={item.href} item={item} viewOnly={viewOnly(item)} waiting={waiting[item.key]} />)}
            </ul>
            {channels.length > 0 && (
              <>
                <h2 id="nav-channels" className="px-2.5 pb-1.5 pt-5 text-xs font-medium text-muted">Sales channels</h2>
                <ul className="space-y-0.5" aria-labelledby="nav-channels">
                  {channels.map((item) => <NavEntry key={item.href} item={item} viewOnly={viewOnly(item)} />)}
                </ul>
              </>
            )}
            {foot.length > 0 && (
              <ul className="mt-auto space-y-0.5 pt-4">
                {foot.map((item) => <NavEntry key={item.href} item={item} viewOnly={viewOnly(item)} />)}
              </ul>
            )}
          </nav>
        </aside>
        {navOpen && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setNavOpen(false)} aria-hidden />}

        <main id="main" tabIndex={-1} className="min-w-0 px-4 pb-10 pt-6 outline-none [--page-x:1rem] sm:px-7">
          <div className="mx-auto flex max-w-[1000px] flex-col gap-4 has-[.page-wide]:max-w-[1400px]">{children}</div>
        </main>
      </div>
      {searching && <GlobalSearch onClose={() => setSearching(false)} />}
    </>
  );
}

/**
 * What is waiting on the team, for the numbers in the sidebar: orders to fulfil and open tickets. Counted again on
 * every screen change and after a change to one of them; not on a timer, which would keep an unattended session from timing out.
 */
function useWaiting(permissions: Permissions, pathname: string): Partial<Record<ModuleKey, Waiting>> {
  const [counts, setCounts] = useState({ orders: 0, support: 0 });
  const seesOrders = canView(permissions, "orders");
  const seesSupport = canView(permissions, "support");
  useEffect(() => {
    let last = 0;
    const load = () => {
      const request = ++last;
      const count = (key: keyof typeof counts, path: string) =>
        // An extra: when it fails, the number stays as it was.
        api<ListPage<unknown>>(path).then((p) => { if (request === last) setCounts((c) => ({ ...c, [key]: p.total })); }).catch(() => undefined);
      if (seesOrders) void count("orders", "/orders?pageSize=1&fulfilment=unfulfilled");
      if (seesSupport) void count("support", "/support/tickets?pageSize=1&status=open");
    };
    load();
    window.addEventListener(WORK_CHANGED, load);
    return () => { last = -1; window.removeEventListener(WORK_CHANGED, load); };
  }, [seesOrders, seesSupport, pathname]);
  return {
    ...(seesOrders && counts.orders > 0 && { orders: { count: counts.orders, what: "to fulfil", title: "Orders to fulfil" } }),
    ...(seesSupport && counts.support > 0 && { support: { count: counts.support, what: "open", title: "Open tickets" } }),
  };
}
interface Waiting { count: number; what: string; title: string }

/** A sidebar link: 34 px, 18 px icon; the open one is white with a shadow. One with sub-items opens when you go there. */
function NavEntry({ item, viewOnly, waiting }: { item: NavItem; viewOnly: boolean; waiting?: Waiting }) {
  const pathname = usePathname();
  const trail = navTrail(pathname);
  const active = trail.item === item;
  const [open, setOpen] = useState(active);
  useEffect(() => setOpen(active), [active]);
  const children = item.ownMenu ? undefined : item.children;
  const child = active && children ? trail.child : undefined;
  // With its sub-items in view, only the open one is highlighted.
  const childShown = Boolean(child && open);
  const Icon = item.icon;
  const on = "bg-surface font-semibold text-ink shadow-nav-active";

  return (
    <li>
      <div className="relative">
        <Link
          href={item.href}
          aria-current={active && !child ? "page" : undefined}
          className={cn(
            "group flex h-[34px] items-center gap-2.5 rounded-control px-2.5 text-sm font-medium text-ink",
            children && "pr-9",
            active && !childShown ? on : active ? "font-semibold" : "hover:bg-black/5",
          )}
        >
          <Icon className="size-[18px] shrink-0 text-[#4a4a4a]" aria-hidden />
          <span className="truncate">{item.label}</span>
          {item.planned && <span className="ml-auto shrink-0 rounded-control bg-line px-1.5 text-xs font-medium text-muted">Planned</span>}
          {waiting && <span title={waiting.title} className="ml-auto shrink-0 rounded-control bg-line px-[7px] text-xs font-semibold text-ink">{waiting.count.toLocaleString("en")}<span className="sr-only"> {waiting.what}</span></span>}
          {viewOnly && !item.planned && <span title="You can look but not change" className={cn(!waiting && "ml-auto")}><Eye className="size-3.5 text-muted" aria-hidden /><span className="sr-only">, view only</span></span>}
        </Link>
        {children && (
          <button
            type="button"
            className="absolute right-1.5 top-[5px] grid size-6 place-items-center rounded-md text-muted hover:bg-black/5 hover:text-ink"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls={`nav-${item.key}-${item.href}`}
            aria-label={`${item.label} submenu`}
          >
            <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} aria-hidden />
          </button>
        )}
      </div>
      {children && (
        <ul id={`nav-${item.key}-${item.href}`} hidden={!open} className="mt-0.5 space-y-0.5">
          {children.map((c) => (
            <li key={c.href}>
              <Link
                href={c.href}
                aria-current={c.href === child?.href ? "page" : undefined}
                className={cn("flex h-8 items-center rounded-control pl-[38px] pr-2.5 text-sm", c.href === child?.href ? on : "font-medium text-muted hover:bg-black/5 hover:text-ink")}
              >
                <span className="truncate">{c.label}</span>
                {c.planned && <span className="ml-auto shrink-0 pl-2 text-xs font-normal text-muted">Planned</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** The bell in the top bar. No notifications are sent yet, so it opens on an empty state. */
function NotificationsMenu() {
  return (
    <Menu
      className="w-80"
      trigger={
        <button type="button" aria-label="Notifications" title="Notifications" className={cn(topIcon, "bg-ink")}>
          <Bell className="size-[18px]" aria-hidden />
        </button>
      }
    >
      <p className="px-2.5 pb-1.5 pt-1 font-semibold">Notifications</p>
      <MenuSeparator />
      <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
        <Bell className="size-6 text-muted" aria-hidden />
        <p className="font-medium">You're all caught up</p>
        <p className="text-note text-muted">New notifications will show up here.</p>
      </div>
    </Menu>
  );
}

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");

function AccountMenu() {
  const { me, signOut } = useSession();
  return (
    <Menu
      className="w-60"
      trigger={
        <button type="button" aria-label={`Account of ${me.user.name}`} className="flex h-9 shrink-0 items-center gap-2 rounded-control pl-1 pr-1 text-sm font-[600] text-white hover:bg-ink sm:pr-2.5">
          <span className="grid size-7 place-items-center rounded-[7px] bg-brand-gold text-[11px] font-bold text-topbar" aria-hidden>{initials(me.user.name)}</span>
          <span className="max-w-36 truncate max-md:hidden">{me.user.name}</span>
        </button>
      }
    >
      <div className="px-2.5 py-2">
        <p className="truncate font-medium">{me.user.name}</p>
        <p className="truncate text-note text-muted">{me.user.email}</p>
        <p className="text-note text-muted">{me.user.roleLabel}</p>
      </div>
      <MenuSeparator />
      <MenuItem asChild><Link href="/profile"><UserRound aria-hidden />Sign-in and sessions</Link></MenuItem>
      <MenuSeparator />
      <MenuItem onSelect={() => void signOut()}><LogOut aria-hidden />Log out</MenuItem>
      <MenuItem danger onSelect={() => void logOutEverywhere()}><LogOut aria-hidden />Log out everywhere</MenuItem>
    </Menu>
  );
}

async function logOutEverywhere() {
  await authClient.revokeSessions().catch(() => undefined);
  window.location.assign("/login?reason=signed-out");
}
