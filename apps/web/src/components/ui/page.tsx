"use client";

import Link from "next/link";
import * as React from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

const CrumbContext = React.createContext<{ title: string | null; setTitle: (title: string | null) => void } | null>(null);

/** Lets the top bar name the record that is open, which the address only knows by id. */
export function CrumbProvider({ children }: { children: React.ReactNode }) {
  const [title, setTitle] = React.useState<string | null>(null);
  const value = React.useMemo(() => ({ title, setTitle }), [title]);
  return <CrumbContext.Provider value={value}>{children}</CrumbContext.Provider>;
}
export const useCrumbTitle = () => React.useContext(CrumbContext)?.title ?? null;

/** The title row of every screen. A plain text title also becomes the last breadcrumb. */
export function PageHeader({ title, badges, description, actions, children }: {
  title: string;
  badges?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Takes the place of the title, for example while it is renamed. */
  children?: React.ReactNode;
}) {
  const setTitle = React.useContext(CrumbContext)?.setTitle;
  React.useEffect(() => {
    setTitle?.(title);
    return () => setTitle?.(null);
  }, [title, setTitle]);

  return (
    <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {children || <h1 className="min-w-0 break-words text-title">{title}</h1>}
          {badges}
        </div>
        {description && <div className="mt-1 max-w-[72ch] text-sm text-muted">{description}</div>}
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

/** Links between the screens of one module. */
export function NavTabs({ label, tabs, current }: { label: string; tabs: readonly Tab[]; current: string }) {
  return (
    <nav aria-label={label} className="page-bleed page-x flex gap-5 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.href === current ? "page" : undefined}
          className={cn("-mb-px whitespace-nowrap border-b-2 pb-2.5 pt-1 text-sm font-medium", t.href === current ? "border-primary text-ink" : "border-transparent text-muted hover:text-ink")}
        >
          {t.label}
        </Link>
      ))}
    </nav>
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
    <div role="group" aria-label={label} className="flex shrink-0 rounded-control bg-sunken p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          aria-label={o.icon ? o.label : undefined}
          title={o.icon ? o.label : undefined}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex h-7 items-center rounded text-note font-medium [&_svg]:size-4",
            o.icon ? "w-8 justify-center" : "px-2.5",
            o.value === value ? "bg-surface text-ink shadow-control ring-1 ring-line-strong" : "text-muted hover:text-ink",
          )}
        >
          {o.icon ?? o.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="px-5 py-14 text-center text-sm">
      <p className="font-medium">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-[48ch] text-muted">{children}</div>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span className={cn("block animate-pulse rounded bg-line-soft", className)} />;
}

/** While a record loads: its two columns, so nothing jumps when it arrives. */
export function RecordSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-3 rounded-panel border border-line bg-surface p-5">
        <Skeleton className="h-4 w-32" />
        {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-9" />)}
      </div>
      <div className="space-y-3 rounded-panel border border-line bg-surface p-5">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}

/** Saving a form: says whether there is anything to save, and stays in view while there is. */
export function SaveBar({ dirty, status, unsaved = "Unsaved changes", children }: { dirty: boolean; status?: React.ReactNode; unsaved?: string; children: React.ReactNode }) {
  return (
    <div className={cn("mt-6 flex flex-wrap items-center gap-3 rounded-panel border bg-surface px-4 py-2.5", dirty ? "sticky bottom-4 z-20 border-line-strong shadow-overlay" : "border-line")}>
      <p className="flex min-w-0 items-center gap-2 text-note text-muted">
        {dirty && <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden />}
        <span className="truncate">{dirty ? unsaved : status}</span>
      </p>
      <div className="ml-auto flex shrink-0 gap-2">{children}</div>
    </div>
  );
}
