"use client";

import { ChevronDown, ChevronLeft, ChevronRight, Eye, LogOut, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, Search, UserRound, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { ALL_NAV, NAV_GROUPS, canView, type NavItem } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { GlobalSearch } from "./global-search";
import { useSession } from "./session-provider";
import { StoreMark } from "./store-mark";
import { Menu, MenuItem, MenuSeparator } from "./ui/menu";
import { CrumbProvider, useCrumbTitle } from "./ui/page";

const SIDEBAR_KEY = "backoffice.sidebar";

const isUnder = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
const isActive = (pathname: string, item: NavItem) => (item.href === "/" ? pathname === "/" : isUnder(pathname, item.href));
/** The closest match: a product's page belongs to Products, the category page only to Categories. */
const activeChild = (pathname: string, item: NavItem) => item.children?.filter((c) => isUnder(pathname, c.href)).sort((a, b) => b.href.length - a.href.length)[0];

const iconButton = "grid size-8 shrink-0 place-items-center rounded-control text-muted hover:bg-sunken hover:text-ink";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { me } = useSession();
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  // Large screens: the sidebar can shrink to its icons; the choice is remembered in this browser.
  // The shell only renders once the session has loaded, so there is no server markup to disagree with.
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === "hidden");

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

  function toggleSidebar() {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? "shown" : "hidden");
    setCollapsed(!collapsed);
    // The button that was pressed goes away: its counterpart takes the focus.
    requestAnimationFrame(() => document.getElementById(collapsed ? "collapse-sidebar" : "expand-sidebar")?.focus());
  }

  return (
    <CrumbProvider>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow-overlay">Skip to content</a>
      <div className={cn("min-h-screen lg:grid", collapsed ? "lg:grid-cols-[56px_minmax(0,1fr)]" : "lg:grid-cols-[236px_minmax(0,1fr)]")}>
        <aside
          id="app-sidebar"
          className={cn(
            "fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col border-r border-line bg-surface transition-transform lg:sticky lg:top-0 lg:h-screen lg:w-auto lg:translate-x-0",
            navOpen ? "translate-x-0" : "-translate-x-full max-lg:invisible",
          )}
          aria-label="Back office navigation"
        >
          <div className={cn("flex h-14 shrink-0 items-center gap-2.5 px-3.5", collapsed && "lg:justify-center lg:px-0")}>
            <StoreMark />
            <span className={cn("min-w-0 truncate text-sm font-semibold", collapsed && "lg:hidden")}>{me.storeName}</span>
            <button type="button" className={cn(iconButton, "ml-auto lg:hidden")} onClick={() => setNavOpen(false)} aria-label="Close menu"><X className="size-5" aria-hidden /></button>
            {!collapsed && (
              <button type="button" id="collapse-sidebar" className={cn(iconButton, "-mr-1 ml-auto max-lg:hidden")} onClick={toggleSidebar} aria-label="Collapse sidebar" title="Collapse sidebar" aria-expanded aria-controls="app-sidebar">
                <PanelLeftClose className="size-[18px]" aria-hidden />
              </button>
            )}
          </div>
          <nav className={cn("flex-1 overflow-y-auto px-2.5 pb-4 pt-1", collapsed && "lg:px-2")} aria-label="Modules">
            {NAV_GROUPS.map((group) => {
              const items = group.items.filter((i) => canView(me.permissions, i.key));
              if (!items.length) return null;
              return (
                <div key={group.label} className={cn("mt-4 first:mt-0", collapsed && "lg:mt-2 lg:border-t lg:border-line-soft lg:pt-2 lg:first:border-t-0 lg:first:pt-0")}>
                  <p className={cn("px-2 pb-1 text-xs font-medium text-muted", collapsed && "lg:sr-only")}>{group.label}</p>
                  <ul className="space-y-px">
                    {items.map((item) => (
                      <NavEntry key={item.href} item={item} collapsed={collapsed} viewOnly={me.permissions[item.key] === "view" && item.key !== "dashboard" && item.key !== "reports"} />
                    ))}
                  </ul>
                </div>
              );
            })}
          </nav>
        </aside>
        {navOpen && <div className="fixed inset-0 z-30 bg-ink/35 lg:hidden" onClick={() => setNavOpen(false)} aria-hidden />}

        <div className="min-w-0 [--page-x:1rem] sm:[--page-x:1.5rem] xl:[--page-x:2rem]">
          <header className="page-x sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface">
            <button type="button" className={cn(iconButton, "-ml-1.5 lg:hidden")} onClick={() => setNavOpen(true)} aria-label="Open menu" aria-expanded={navOpen} aria-controls="app-sidebar"><MenuIcon className="size-5" aria-hidden /></button>
            {collapsed && (
              <button type="button" id="expand-sidebar" className={cn(iconButton, "-ml-2 max-lg:hidden")} onClick={toggleSidebar} aria-label="Open sidebar" title="Open sidebar" aria-expanded={false} aria-controls="app-sidebar">
                <PanelLeftOpen className="size-[18px]" aria-hidden />
              </button>
            )}
            <Breadcrumbs />
            <button
              type="button"
              onClick={() => setSearching(true)}
              aria-label="Search the back office"
              aria-keyshortcuts="Control+K Meta+K"
              className="ml-auto flex h-8 shrink-0 items-center gap-2 rounded-control text-sm text-muted hover:text-ink max-md:w-8 max-md:justify-center max-md:hover:bg-sunken md:w-60 md:border md:border-line md:bg-canvas md:px-2.5 md:hover:border-line-strong"
            >
              <Search className="size-4" aria-hidden />
              <span className="max-md:hidden">Search</span>
              <kbd className="ml-auto font-sans text-xs max-md:hidden">Ctrl K</kbd>
            </button>
            <AccountMenu />
          </header>
          <main id="main" tabIndex={-1} className="page-x py-6 outline-none">{children}</main>
        </div>
      </div>
      {searching && <GlobalSearch onClose={() => setSearching(false)} />}
    </CrumbProvider>
  );
}

/** Module / screen / record. On a phone: a link one step up, and where you are. */
function Breadcrumbs() {
  const pathname = usePathname();
  const title = useCrumbTitle();
  const item = ALL_NAV.find((n) => isActive(pathname, n));
  const child = item && activeChild(pathname, item);
  const crumbs: { label: string; href?: string }[] = [];
  if (item) crumbs.push({ label: item.label, href: item.href });
  if (item && child) crumbs.push({ label: child.label, href: child.href });
  if (title && crumbs.at(-1)?.href !== pathname) crumbs.push({ label: title });
  const up = crumbs.at(-2);

  return (
    <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
      {up?.href && up.href !== pathname && (
        <Link href={up.href} className="flex min-w-0 items-center gap-0.5 text-sm font-medium text-muted sm:hidden">
          <ChevronLeft className="size-4 shrink-0" aria-hidden /><span className="truncate">{up.label}</span>
        </Link>
      )}
      <ol className={cn("flex min-w-0 items-center gap-1.5 text-sm", up?.href && up.href !== pathname && "max-sm:hidden")}>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <Fragment key={`${i}-${c.label}`}>
              {i > 0 && <li aria-hidden className="text-line-strong"><ChevronRight className="size-3.5" /></li>}
              <li className={cn("min-w-0 truncate", !last && "shrink-0")}>
                {last || !c.href ? <span aria-current="page" className="font-medium">{c.label}</span> : <Link href={c.href} className="text-muted hover:text-ink">{c.label}</Link>}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

/** A sidebar link. One with sub-items opens when you go there, and can be opened or closed with its arrow. */
function NavEntry({ item, viewOnly, collapsed }: { item: NavItem; viewOnly: boolean; collapsed: boolean }) {
  const pathname = usePathname();
  const active = isActive(pathname, item);
  const [open, setOpen] = useState(active);
  useEffect(() => setOpen(active), [active]);
  const child = activeChild(pathname, item);
  // With its sub-items in view, only the open one is highlighted.
  const childShown = Boolean(child && open);
  const Icon = item.icon;

  return (
    <li>
      <div className="relative">
        <Link
          href={item.href}
          title={collapsed ? item.label : undefined}
          aria-current={active && !child ? "page" : undefined}
          className={cn(
            "group flex h-8 items-center gap-2.5 rounded-control px-2 text-sm font-medium",
            item.children && "pr-9",
            collapsed && "lg:justify-center lg:px-0",
            active ? "text-ink" : "text-ink-soft hover:bg-canvas hover:text-ink",
            active && !childShown && "bg-sunken",
            active && collapsed && "lg:bg-sunken",
          )}
        >
          <Icon className={cn("size-4 shrink-0", active ? "text-primary" : "text-faint group-hover:text-ink-soft")} strokeWidth={active ? 2.25 : 2} aria-hidden />
          <span className={cn("truncate", collapsed && "lg:sr-only")}>{item.label}</span>
          {item.planned && <span className={cn("ml-auto shrink-0 text-xs font-normal text-muted", collapsed && "lg:hidden")}>Planned</span>}
          {viewOnly && !item.planned && <span title="You can look but not change" className={cn("ml-auto", collapsed && "lg:hidden")}><Eye className="size-3.5 text-faint" aria-hidden /><span className="sr-only">, view only</span></span>}
        </Link>
        {item.children && (
          <button
            type="button"
            className={cn("absolute right-1 top-1 grid size-6 place-items-center rounded text-faint hover:bg-line-soft hover:text-ink", collapsed && "lg:hidden")}
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls={`nav-${item.key}`}
            aria-label={`${item.label} submenu`}
          >
            <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} aria-hidden />
          </button>
        )}
      </div>
      {item.children && (
        <ul id={`nav-${item.key}`} hidden={!open} className={cn("mt-px space-y-px", collapsed && "lg:hidden")}>
          {item.children.map((c) => (
            <li key={c.href}>
              <Link
                href={c.href}
                aria-current={c === child ? "page" : undefined}
                className={cn("flex h-[30px] items-center rounded-control pl-[34px] pr-2 text-note", c === child ? "bg-sunken font-medium text-ink" : "text-muted hover:bg-canvas hover:text-ink")}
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

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");

function AccountMenu() {
  const { me, signOut } = useSession();
  return (
    <Menu
      className="w-60"
      trigger={
        <button type="button" aria-label={`Account of ${me.user.name}`} className="ml-1 grid size-8 shrink-0 place-items-center rounded-full bg-sunken text-xs font-semibold text-ink-soft ring-1 ring-inset ring-line-strong hover:text-ink">
          {initials(me.user.name)}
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
