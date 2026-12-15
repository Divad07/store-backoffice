import { cn } from "@/lib/utils";

/** Quick filters with how many items each one finds. */
export function FilterChips({ options, value, onChange }: { options: { value: string; label: string; count?: number }[]; value: string; onChange: (value: string) => void }) {
  return (
    <div role="group" aria-label="Show" className="flex min-w-0 gap-1 overflow-x-auto">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn("h-7 shrink-0 whitespace-nowrap rounded px-2.5 text-note font-medium", value === o.value ? "bg-sunken text-ink" : "text-muted hover:bg-canvas hover:text-ink")}
        >
          {o.label}{o.count !== undefined && <span className="ml-1.5 font-normal text-muted">{o.count.toLocaleString("en")}</span>}
        </button>
      ))}
    </div>
  );
}

export function PageCheckbox({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex shrink-0 cursor-pointer items-center gap-2 text-note text-muted">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label="Select all on this page" />
      <span className="max-sm:hidden">Select page</span>
    </label>
  );
}
