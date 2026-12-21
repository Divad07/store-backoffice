"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export function Menu({ trigger, children, className }: { trigger: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={cn("z-50 min-w-48 rounded-panel bg-surface p-1.5 text-sm shadow-overlay", className)}>
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function MenuItem({ children, onSelect, danger, disabled, asChild }: { children: React.ReactNode; onSelect?: () => void; danger?: boolean; disabled?: boolean; asChild?: boolean }) {
  return (
    <DropdownMenu.Item
      asChild={asChild}
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        "flex min-h-8 cursor-pointer items-center gap-2 rounded-control px-2.5 py-1.5 outline-none data-[disabled]:cursor-default data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
        danger ? "text-danger-solid data-[highlighted]:bg-danger-tint" : "data-[highlighted]:bg-canvas [&_svg]:text-muted",
      )}
    >
      {children}
    </DropdownMenu.Item>
  );
}

/** One of several choices that can be on together. The menu stays open to pick more. */
export function MenuCheck({ children, checked, onChange, depth = 0 }: { children: React.ReactNode; checked: boolean; onChange: (checked: boolean) => void; depth?: number }) {
  return (
    <DropdownMenu.CheckboxItem
      checked={checked}
      onCheckedChange={onChange}
      onSelect={(e) => e.preventDefault()}
      className="flex min-h-8 cursor-pointer items-center gap-2 rounded-control px-2.5 py-1.5 outline-none data-[highlighted]:bg-canvas"
      style={{ paddingLeft: 10 + depth * 18 }}
    >
      <span className={cn("grid size-4 shrink-0 place-items-center rounded", checked ? "bg-ink text-white" : "shadow-[inset_0_0_0_1px_var(--input-border)]")} aria-hidden>
        {checked && <Check className="size-3" />}
      </span>
      <span className="min-w-0 break-words">{children}</span>
    </DropdownMenu.CheckboxItem>
  );
}

export const MenuSeparator = () => <DropdownMenu.Separator className="-mx-1 my-1 h-px bg-line-soft" />;
