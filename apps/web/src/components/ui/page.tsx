"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import { ALL_NAV, type NavChild, type NavItem } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { Button } from "./button";

const isUnder = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
/** The sidebar entry a page belongs to, the link under it that is closest to the address, and the screen: that link or one of its tabs. */
export function navTrail(pathname: string): { item?: NavItem; child?: NavChild; screen?: Tab } {
  const item = ALL_NAV.find((n) => (n.href === "/" ? pathname === "/" : isUnder(pathname, n.href)));
  const closest = item?.children
    ?.flatMap((child) => (child.tabs ?? [child]).map((screen) => ({ child, screen })))
    .filter(({ screen }) => isUnder(pathname, screen.href))
    .sort((a, b) => b.screen.href.length - a.screen.href.length)[0];
  return { item, ...closest };
}

/**
 * The title row of every screen: 20/700 title, badges beside it, a line of meta under it and the
 * actions on the right, primary last. A screen inside a module gets a back arrow to the list it
 * came from; a module's own screen shows the module's icon,
 * except where the module has its own menu beside it.
 */
export function PageHeader({ title, badges, description, actions, back, children }: {
  title: string;
  badges?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Where the back arrow goes, when it isn't the module's list. `false` hides it. */
  back?: string | false;
  /** Takes the place of the title, for example while it is renamed. */
  children?: React.ReactNode;
}) {
  const pathname = usePathname();
  const { item, screen } = navTrail(pathname);
  const up = back === false ? undefined : back ?? (screen && screen.href !== pathname ? screen.href : item && item.href !== pathname && !screen ? item.href : undefined);
  const upLabel = up && (ALL_NAV.flatMap((n) => [n, ...(n.children ?? []).flatMap((c) => c.tabs ?? [c])]).find((n) => n.href === up)?.label);
  const Icon = !up && item && !item.ownMenu && (item.href === pathname || screen?.href === pathname) ? item.icon : null;

  return (
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="flex min-w-0 flex-1 basis-64 items-start gap-2.5">
        {up ? (
          <Link href={up} aria-label={upLabel ? `Back to ${upLabel}` : "Back"} title={upLabel ? `Back to ${upLabel}` : "Back"} className="-ml-1 grid size-7 shrink-0 place-items-center rounded-control text-ink hover:bg-line">
            <ArrowLeft className="size-[18px]" aria-hidden />
          </Link>
        ) : Icon ? (
          <span className="grid size-7 shrink-0 place-items-center text-ink" aria-hidden><Icon className="size-5" /></span>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
            {children || <h1 className="min-w-0 break-words text-title">{title}</h1>}
            {badges}
          </div>
          {description && <div className="mt-0.5 max-w-[72ch] text-sm text-muted">{description}</div>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Instead of a screen: a record that is gone, or something the role can't do. */
export function PageMessage({ title, children, href, link }: { title: string; children?: React.ReactNode; href: string; link: string }) {
  return (
    <div className="mx-auto max-w-md py-20 text-center">
      <h1 className="text-section">{title}</h1>
      {children && <p className="mt-1.5 text-sm text-muted">{children}</p>}
      <Button asChild variant="secondary" className="mt-5"><Link href={href}>{link}</Link></Button>
    </div>
  );
}

export interface Tab { href: string; label: string }

/**
 * Links between screens that belong together. They sit in the top row of each screen's card, so
 * they stay in the same place whichever one is open. `children` go on the right of the row.
 */
export function NavTabs({ label, tabs, current, children }: { label: string; tabs: readonly Tab[]; current: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-soft px-2 py-2">
      <nav aria-label={label} className="flex min-w-0 gap-0.5 overflow-x-auto">
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.href === current ? "page" : undefined}
            className={cn(
              "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-control px-3 text-sm",
              t.href === current ? "bg-line font-semibold text-ink" : "font-medium text-muted hover:bg-sunken hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {children && <div className="flex min-w-0 flex-1 justify-end">{children}</div>}
    </div>
  );
}

/** Two or more ways to look at the same thing. */
export function Segmented<T extends string | number>({ label, options, value, onChange }: {
  label: string;
  options: readonly { value: T; label: string; icon?: React.ReactNode }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 gap-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          aria-label={o.icon ? o.label : undefined}
          title={o.icon ? o.label : undefined}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex h-7 items-center rounded-control text-sm [&_svg]:size-4",
            o.icon ? "w-8 justify-center" : "px-2.5",
            o.value === value ? "bg-line font-semibold text-ink" : "font-medium text-muted hover:bg-sunken hover:text-ink",
          )}
        >
          {o.icon ?? o.label}
        </button>
      ))}
    </div>
  );
}

/** An empty list. `illustration` replaces the small mark with a sketch of what will appear here. */
export function EmptyState({ title, children, action, illustration }: { title: string; children?: React.ReactNode; action?: React.ReactNode; illustration?: React.ReactNode }) {
  return (
    <div className={cn("px-4 text-center text-sm", illustration ? "py-12" : "py-14")}>
      {illustration ? (
        <div className="mx-auto mb-5 flex justify-center" aria-hidden>{illustration}</div>
      ) : (
        <span className="mx-auto mb-3 block size-10 rounded-panel bg-brand/8 shadow-[inset_0_0_0_1px_rgb(15_93_94/0.15)]" aria-hidden>
          <span className="relative left-[26px] top-[6px] block size-2 rounded-[2px] bg-brand-gold" />
        </span>
      )}
      <p className="text-section">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-[48ch] text-muted">{children}</div>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span className={cn("block animate-pulse rounded-md bg-line-soft", className)} />;
}

/** While a record loads: its two columns, so nothing jumps when it arrives. */
export function RecordSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="record-grid">
      <div className="card space-y-3 p-4">
        <Skeleton className="h-4 w-32" />
        {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-9" />)}
      </div>
      <div className="card space-y-3 p-4">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}

/** Unsaved edits on a long record: a dark bar above its title that stays in view while scrolling. */
export function UnsavedBar({ children }: { children: React.ReactNode }) {
  return (
    <div role="region" aria-label="Unsaved changes" className="sticky top-16 z-20 flex min-h-13 items-center gap-3 rounded-panel bg-topbar px-4 py-2.5 text-white">
      <p className="min-w-0 truncate text-sm font-[600]">Unsaved changes</p>
      <div className="ml-auto flex shrink-0 gap-2">{children}</div>
    </div>
  );
}

/**
 * Saving a form. With unsaved edits it is the dark save bar, which covers the top bar like the
 * spec asks; otherwise a quiet line under the form with what was last saved.
 */
export function SaveBar({ dirty, status, unsaved = "Unsaved changes", children }: { dirty: boolean; status?: React.ReactNode; unsaved?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3",
        dirty
          ? "fixed inset-x-0 top-0 z-40 min-h-14 bg-topbar px-4 py-2.5 text-white sm:px-6 [&_button[data-variant=secondary]]:bg-ink [&_button[data-variant=secondary]]:text-white [&_button[data-variant=secondary]]:shadow-none [&_button[data-variant=secondary]:hover]:bg-[#4a4a4a]"
          : "mt-4 px-1 py-2",
      )}
      role={dirty ? "region" : undefined}
      aria-label={dirty ? unsaved : undefined}
    >
      <p className={cn("flex min-w-0 items-center gap-2 text-sm", dirty ? "font-[600]" : "text-muted")}>
        <span className="truncate">{dirty ? unsaved : status}</span>
      </p>
      <div className={cn("ml-auto flex shrink-0 gap-2", dirty && "[&_button[data-variant=primary]]:bg-white [&_button[data-variant=primary]]:text-ink [&_button[data-variant=primary]]:shadow-none [&_button[data-variant=primary]:hover]:bg-line")}>{children}</div>
    </div>
  );
}
