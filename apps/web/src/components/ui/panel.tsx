import * as React from "react";
import { cn } from "@/lib/utils";

/** A bordered work surface. Panels are flat: hierarchy comes from size and type, not shadows. */
export function Panel({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section className={cn("relative rounded-[var(--radius-panel)] border border-line bg-surface", className)} {...props} />;
}

export function PanelHeader({ title, description, action, className }: { title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <header className={cn("flex items-start justify-between gap-4 border-b border-line-soft px-5 py-4", className)}>
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      </div>
      {action}
    </header>
  );
}

const badgeTones = {
  neutral: "bg-canvas text-ink-soft border-line",
  good: "bg-shelf-tint text-shelf-strong border-shelf/20",
  warn: "bg-amber-tint text-amber border-amber/20",
  bad: "bg-danger-tint text-danger border-danger/20",
};

export function Badge({ tone = "neutral", className, children }: { tone?: keyof typeof badgeTones; className?: string; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold", badgeTones[tone], className)}>{children}</span>;
}
