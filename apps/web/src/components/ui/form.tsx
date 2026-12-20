import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "h-8 w-full rounded-control border-0 bg-field px-3 text-sm text-ink shadow-[0_0_0_1px_var(--input-border)] placeholder:text-muted",
        "focus-visible:shadow-focus focus-visible:outline-none",
        "aria-[invalid=true]:shadow-[0_0_0_1px_var(--text-critical)] disabled:bg-sunken disabled:text-muted disabled:shadow-[0_0_0_1px_var(--color-line)]",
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
        "select-arrow h-8 w-full truncate rounded-control border-0 bg-field pl-3 pr-8 text-sm text-ink shadow-[0_0_0_1px_var(--input-border)] disabled:bg-sunken disabled:text-muted disabled:shadow-[0_0_0_1px_var(--color-line)]",
        "focus-visible:shadow-focus focus-visible:outline-none",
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
        "w-full rounded-control border-0 bg-field px-3 py-1.5 text-sm leading-5 text-ink shadow-[0_0_0_1px_var(--input-border)] placeholder:text-muted",
        "focus-visible:shadow-focus focus-visible:outline-none aria-[invalid=true]:shadow-[0_0_0_1px_var(--text-critical)] disabled:bg-sunken disabled:text-muted disabled:shadow-[0_0_0_1px_var(--color-line)]",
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
    <div className={cn("space-y-1", className)}>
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
      {error ? <p role="alert" className="flex items-start gap-1.5 text-note text-danger"><AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />{error}</p> : hint && <p className="text-note text-muted">{hint}</p>}
    </div>
  );
}

/** Banners: a tinted card with a coloured edge. Errors that belong to one field go under that field instead. */
const alertStyles = {
  error: { cls: "bg-danger-tint shadow-[inset_0_0_0_1px_#e5776d]", bar: "bg-[#e5776d]", Icon: AlertCircle, icon: "text-danger" },
  success: { cls: "bg-success-tint/60 shadow-[inset_0_0_0_1px_#7fd1a6]", bar: "bg-[#7fd1a6]", Icon: CheckCircle2, icon: "text-success" },
  info: { cls: "bg-primary-tint shadow-[inset_0_0_0_1px_#91d0ff]", bar: "bg-[#91d0ff]", Icon: Info, icon: "text-[#00527c]" },
  warning: { cls: "bg-warning-tint shadow-[inset_0_0_0_1px_#e8c34a]", bar: "bg-[#e8c34a]", Icon: AlertTriangle, icon: "text-warning" },
};

export function Alert({ tone = "info", children, className }: { tone?: keyof typeof alertStyles; children: React.ReactNode; className?: string }) {
  const { cls, bar, Icon, icon } = alertStyles[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex gap-2.5 rounded-panel px-3.5 py-3 text-sm text-ink", cls, className)}>
      <span className={cn("w-1 shrink-0 self-stretch rounded-full", bar)} aria-hidden />
      <Icon className={cn("mt-0.5 size-4 shrink-0", icon)} aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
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
      className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:shadow-focus focus-visible:outline-none disabled:opacity-50", checked ? "bg-ink" : "bg-[#b5b5b5]")}
    >
      <span className={cn("absolute left-0.5 top-0.5 size-4 rounded-full bg-white transition-transform", checked && "translate-x-4")} />
    </button>
  );
}
