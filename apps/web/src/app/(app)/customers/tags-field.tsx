"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { Input } from "@/components/ui/form";
import { Badge } from "@/components/ui/panel";
import type { Tag } from "@/lib/customers";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Tags are added with Enter, a comma or by leaving the field. */
export function TagsField({ tags, used, onChange, canEdit }: { tags: string[]; used: Tag[]; onChange: (tags: string[]) => void; canEdit: boolean }) {
  const [text, setText] = useState("");

  function add(typed: string) {
    const next = [...tags];
    for (const part of typed.split(",")) {
      const name = part.trim();
      // "vip" picks an existing "VIP".
      if (name && !next.some((t) => same(t, name))) next.push(used.find((u) => same(u.tag, name))?.tag ?? name);
    }
    if (next.length > tags.length) onChange(next);
    setText("");
  }

  return (
    <div className="space-y-3">
      {tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <li key={t} className="max-w-full">
              <Badge className="max-w-full">
                <span className="truncate">{t}</span>
                {canEdit && (
                  <button type="button" aria-label={`Remove tag ${t}`} onClick={() => onChange(tags.filter((other) => other !== t))} className="-mr-1 rounded-full p-1 text-muted hover:bg-line-soft hover:text-ink">
                    <X className="size-3" aria-hidden />
                  </button>
                )}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {!canEdit && !tags.length && <p className="text-sm text-muted">No tags.</p>}
      {canEdit && (
        <>
          <Input
            aria-label="Add a tag"
            placeholder="Add a tag, like VIP"
            list="customer-tags"
            maxLength={40}
            value={text}
            onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setText(e.target.value))}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault(); // Enter would save the whole form.
              add(text);
            }}
            onBlur={() => add(text)}
          />
          <datalist id="customer-tags">
            {used.filter((u) => !tags.some((t) => same(t, u.tag))).map((u) => <option key={u.tag} value={u.tag} />)}
          </datalist>
        </>
      )}
    </div>
  );
}
