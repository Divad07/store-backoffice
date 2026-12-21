import * as React from "react";
import { cn } from "@/lib/utils";

/** A card: white, 12 px corners and a hairline ring. Padding 16, title 14/650 with 12 below. */
export function Panel({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section className={cn("card relative", className)} {...props} />;
}

export function PanelHeader({ title, description, action, className }: { title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <header className={cn("flex items-start justify-between gap-4 px-4 pt-4", className)}>
      <div className="min-w-0">
        <h2 className="text-section">{title}</h2>
        {description && <p className="mt-0.5 text-note text-muted">{description}</p>}
      </div>
      {action}
    </header>
  );
}

/** The column beside a record: a stack of small cards, one per subject. */
export function Rail({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return <aside className={cn("flex min-w-0 flex-col gap-4", className)} {...props} />;
}

export function RailSection({ title, action, className, children }: { title: string; action?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section className={cn("card p-4", className)}>
      <header className="mb-3 flex min-h-5 items-center justify-between gap-3">
        <h2 className="text-section">{title}</h2>
        {action}
      </header>
      <div className="text-sm">{children}</div>
    </section>
  );
}

/**
 * The spec's badges. Neutral is for settled states (Paid, Fulfilled, Draft, tags). The others
 * carry a ring dot when `dot` is set, so a status reads apart from a plain label.
 */
const badgeTones = {
  neutral: { cls: "bg-line text-ink", dot: "border-muted" },
  /** Refunded, Returned, Archived: settled and out of the way. */
  subdued: { cls: "bg-line text-muted", dot: "border-faint" },
  info: { cls: "bg-[#e0f0ff] text-[#00527c]", dot: "border-[#00527c]" },
  good: { cls: "bg-success-tint text-success-ink", dot: "border-success" },
  /** Unfulfilled and anything waiting on the team. */
  attention: { cls: "bg-[#ffeb78] text-[#4f4700]", dot: "border-[#9c8500]" },
  /** Payment pending and anything waiting on someone else. */
  warn: { cls: "bg-[#ffd6a4] text-warning-ink", dot: "border-[#b28400]" },
  bad: { cls: "bg-danger-tint text-danger", dot: "border-danger-solid" },
};
export type BadgeTone = keyof typeof badgeTones;

export function Badge({ tone = "neutral", dot, className, children }: { tone?: BadgeTone; dot?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex h-5 max-w-full items-center gap-[5px] whitespace-nowrap rounded-control px-2 text-xs font-medium", badgeTones[tone].cls, className)}>
      {/* Settled states (grey) never carry a dot. */}
      {dot && tone !== "neutral" && tone !== "subdued" && <span className={cn("size-1.5 shrink-0 rounded-full border-[1.5px]", badgeTones[tone].dot)} aria-hidden />}
      {children}
    </span>
  );
}

/** The row of numbers above a list: label 12/550, value 16/700, split by hairlines. A figure with `onClick` filters the list. */
export function SummaryStrip({ label, className, items }: { label: string; className?: string; items: { label: string; value: React.ReactNode; onClick?: () => void; current?: boolean }[] }) {
  return (
    <section aria-label={label} className={cn("card flex flex-wrap overflow-hidden", className)}>
      {items.map((i) => {
        const inner = (
          <>
            <span className="block text-xs font-medium text-muted">{i.label}</span>
            <span className="mt-0.5 block text-metric">{i.value}</span>
          </>
        );
        const cls = "min-w-0 flex-1 basis-40 border-line-soft px-4 py-3 text-left [&:not(:first-child)]:border-l";
        return i.onClick ? (
          <button key={i.label} type="button" onClick={i.onClick} aria-pressed={i.current} className={cn(cls, "hover:bg-sunken", i.current && "bg-sunken")}>{inner}</button>
        ) : (
          <div key={i.label} className={cls}>{inner}</div>
        );
      })}
    </section>
  );
}
