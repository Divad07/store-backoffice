"use client";

import { Field, Input, Select } from "@/components/ui/form";
import { AUDIENCE_ORDERS, needsDays, type Audience, type AudienceOrders } from "@/lib/campaigns";
import type { Tag } from "@/lib/customers";

export function AudienceFields({ audience, tags, onChange }: { audience: Audience; tags: Tag[]; onChange: (audience: Audience) => void }) {
  const change = (patch: Partial<Audience>) => onChange({ ...audience, ...patch });
  // A chosen tag stays visible even if nobody has it any more.
  const names = [...tags.map((t) => t.tag), ...audience.tags.filter((t) => !tags.some((u) => u.tag === t))];

  return (
    <>
      {names.length > 0 && (
        <fieldset>
          <legend className="mb-1.5 text-note font-medium">Tags</legend>
          <div className="flex max-h-40 flex-wrap gap-x-4 gap-y-1.5 overflow-y-auto">
            {names.map((name) => (
              <label key={name} className="flex max-w-full items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={audience.tags.includes(name)}
                  onChange={(e) => change({ tags: e.target.checked ? [...audience.tags, name] : audience.tags.filter((t) => t !== name) })}
                />
                <span className="truncate">{name}</span>
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-note text-muted">{audience.tags.length ? "Customers with any of the chosen tags." : "None chosen: the tags don't matter."}</p>
        </fieldset>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Orders" htmlFor="orders">
          <Select
            id="orders"
            value={audience.orders}
            onChange={(e) => {
              const orders = e.target.value as AudienceOrders;
              change({ orders, days: needsDays(orders) ? audience.days ?? 90 : null });
            }}
          >
            {Object.entries(AUDIENCE_ORDERS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </Select>
        </Field>
        {needsDays(audience.orders) && (
          <Field label={audience.orders === "recent" ? "In the last (days)" : "Not in the last (days)"} htmlFor="days" required>
            <Input id="days" type="number" min={1} max={3650} value={audience.days ?? ""} onChange={(e) => change({ days: e.target.value ? Number(e.target.value) : null })} />
          </Field>
        )}
      </div>
    </>
  );
}
