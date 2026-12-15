import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "h-9 w-full rounded-control border border-line-strong bg-surface px-3 text-sm shadow-control text-ink placeholder:text-faint",
        "focus-visible:border-primary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primary/20",
        "aria-[invalid=true]:border-danger disabled:bg-sunken disabled:text-ink-soft",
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
        "select-arrow h-9 w-full truncate rounded-control border border-line-strong bg-surface pl-3 pr-8 text-sm text-ink shadow-control disabled:bg-sunken disabled:text-muted",
        "focus-visible:border-primary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primary/20",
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
        "w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm shadow-control leading-relaxed text-ink placeholder:text-faint",
        "focus-visible:border-primary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primary/20 disabled:bg-sunken disabled:text-ink-soft",
        className,
      )}
      {...props}
    />
  ),
);
Textarea.displayName = "Textarea";

/** A label, its field and a line of help. `required` and `optional` say so next to the label, `error` replaces the help. */
export function Field({ label, htmlFor, hint, action, required, optional, error, className, children }: {
  label: string;
  htmlFor: string;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  required?: boolean;
  optional?: boolean;
  error?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex min-h-5 items-center justify-between gap-3">
        <label htmlFor={htmlFor} className="text-note font-medium text-ink">
          {label}
          {required && <span className="text-danger" aria-hidden> *</span>}
          {required && <span className="sr-only"> (required)</span>}
          {optional && <span className="font-normal text-muted"> (optional)</span>}
        </label>
        {action}
      </div>
      {children}
      {error ? <p role="alert" className="text-note text-danger">{error}</p> : hint && <p className="text-note text-muted">{hint}</p>}
    </div>
  );
}

const alertStyles = {
  error: { cls: "border-danger/20 bg-danger-tint text-danger", Icon: AlertCircle },
  success: { cls: "border-success/20 bg-success-tint text-success", Icon: CheckCircle2 },
  info: { cls: "border-line bg-sunken text-ink-soft", Icon: Info },
  warning: { cls: "border-warning/20 bg-warning-tint text-warning", Icon: AlertTriangle },
};

export function Alert({ tone = "info", children, className }: { tone?: keyof typeof alertStyles; children: React.ReactNode; className?: string }) {
  const { cls, Icon } = alertStyles[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex gap-2.5 rounded-control border px-3 py-2.5 text-sm", cls, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** On or off, and it happens straight away. For something that is saved with a form, use a checkbox. */
export function Switch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50", checked ? "bg-primary" : "bg-faint")}
    >
      <span className={cn("absolute left-0.5 top-0.5 size-4 rounded-full bg-white transition-transform", checked && "translate-x-4")} />
    </button>
  );
}
