import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "h-10 w-full rounded-[var(--radius-control)] border border-line bg-surface px-3 text-[15px] text-ink placeholder:text-faint",
        "focus-visible:border-shelf focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-shelf/15",
        "aria-[invalid=true]:border-danger disabled:bg-canvas",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        "select-arrow h-10 w-full truncate rounded-[var(--radius-control)] border border-line bg-surface pl-3 pr-9 text-[15px] text-ink",
        "focus-visible:border-shelf focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-shelf/15",
        className,
      )}
      {...props}
    />
  ),
);
Select.displayName = "Select";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        "w-full rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-[15px] leading-relaxed text-ink placeholder:text-faint",
        "focus-visible:border-shelf focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-shelf/15 disabled:bg-canvas",
        className,
      )}
      {...props}
    />
  ),
);
Textarea.displayName = "Textarea";

export function Field({ label, htmlFor, hint, action, children }: { label: string; htmlFor: string; hint?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={htmlFor} className="text-sm font-semibold text-ink">
          {label}
        </label>
        {action}
      </div>
      {children}
      {hint && <p className="text-[13px] text-muted">{hint}</p>}
    </div>
  );
}

const alertStyles = {
  error: { cls: "border-danger/25 bg-danger-tint text-danger", Icon: AlertCircle },
  success: { cls: "border-shelf/25 bg-shelf-tint text-shelf-strong", Icon: CheckCircle2 },
  info: { cls: "border-line bg-canvas text-ink-soft", Icon: Info },
  warning: { cls: "border-amber/25 bg-amber-tint text-amber", Icon: AlertCircle },
};

export function Alert({ tone = "info", children, className }: { tone?: keyof typeof alertStyles; children: React.ReactNode; className?: string }) {
  const { cls, Icon } = alertStyles[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex gap-2.5 rounded-[var(--radius-control)] border px-3 py-2.5 text-sm", cls, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
