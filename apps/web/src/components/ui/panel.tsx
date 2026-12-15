import * as React from "react";
import { cn } from "@/lib/utils";

/** A bordered work surface. Panels are flat: hierarchy comes from size and type, not shadows. */
export function Panel({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section className={cn("relative rounded-panel border border-line bg-surface", className)} {...props} />;
}

export function PanelHeader({ title, description, action, className }: { title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <header className={cn("flex items-start justify-between gap-4 px-5 pt-4", className)}>
      <div className="min-w-0">
        <h2 className="text-section">{title}</h2>
        {description && <p className="mt-0.5 text-note text-muted">{description}</p>}
      </div>
      {action}
    </header>
  );
}

/** The column beside a record: one surface with divided sections, instead of a stack of cards. */
export function Rail({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return <aside className={cn("min-w-0 divide-y divide-line rounded-panel border border-line bg-surface", className)} {...props} />;
}

export function RailSection({ title, action, className, children }: { title: string; action?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section className={cn("px-5 py-4 lg:px-4", className)}>
      <header className="mb-2.5 flex min-h-6 items-center justify-between gap-3">
        <h2 className="text-note font-semibold">{title}</h2>
        {action}
      </header>
      <div className="text-sm">{children}</div>
    </section>
  );
}

const badgeTones = {
  neutral: { cls: "bg-sunken text-ink-soft", dot: "bg-faint" },
  info: { cls: "bg-primary-tint text-primary-strong", dot: "bg-primary" },
  good: { cls: "bg-success-tint text-success", dot: "bg-success" },
  warn: { cls: "bg-warning-tint text-warning", dot: "bg-warning" },
  bad: { cls: "bg-danger-tint text-danger", dot: "bg-danger" },
};
export type BadgeTone = keyof typeof badgeTones;

/** `dot` marks a status, so it reads apart from plain labels such as tags. */
export function Badge({ tone = "neutral", dot, className, children }: { tone?: BadgeTone; dot?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex h-[22px] max-w-full items-center gap-1.5 whitespace-nowrap rounded px-1.5 text-xs font-medium", badgeTones[tone].cls, className)}>
      {dot && <span className={cn("size-1.5 shrink-0 rounded-full", badgeTones[tone].dot)} aria-hidden />}
      {children}
    </span>
  );
}
