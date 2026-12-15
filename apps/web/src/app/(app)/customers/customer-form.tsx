"use client";

import { Field, Input } from "@/components/ui/form";
import type { Customer, Tag } from "@/lib/customers";
import { toDraft, type AddressDraft } from "./addresses-editor";

/** A customer while being edited: empty fields are empty text. */
export interface CustomerForm {
  name: string;
  email: string;
  phone: string;
  tags: string[];
  addresses: AddressDraft[];
}

export const EMPTY_CUSTOMER: CustomerForm = { name: "", email: "", phone: "", tags: [], addresses: [] };
export const toForm = (c: Customer): CustomerForm => ({ name: c.name, email: c.email ?? "", phone: c.phone ?? "", tags: c.tags, addresses: c.addresses.map(toDraft) });
export const toBody = (form: CustomerForm) => ({ ...form, addresses: form.addresses.map(({ key: _, ...a }) => a) });

/** Catches what would be confusing to get back from the server. */
export function firstProblem(form: CustomerForm): string | null {
  if (!form.name.trim()) return "Enter a name.";
  if (!form.email.trim() && !form.phone.trim()) return "Enter an email address or a phone number.";
  for (const [i, a] of form.addresses.entries()) {
    const missing = !a.line1.trim() ? "Enter the street address" : !a.city.trim() ? "Enter the city" : !a.country ? "Choose the country" : null;
    if (missing) return `${missing} of address ${i + 1}, or remove that address.`;
  }
  return null;
}

export interface CustomerFieldsProps { form: CustomerForm; onChange: (patch: Partial<CustomerForm>) => void; usedTags: Tag[] }

export function ContactFields({ form, onChange }: Pick<CustomerFieldsProps, "form" | "onChange">) {
  const text = (f: "name" | "email" | "phone") => ({
    id: f,
    value: form[f],
    autoComplete: "off",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange({ [f]: e.target.value }),
  });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Name" htmlFor="name" required className="sm:col-span-2"><Input {...text("name")} maxLength={120} autoFocus /></Field>
      <Field label="Email" htmlFor="email"><Input {...text("email")} type="email" maxLength={254} /></Field>
      <Field label="Phone" htmlFor="phone"><Input {...text("phone")} type="tel" maxLength={40} /></Field>
    </div>
  );
}
