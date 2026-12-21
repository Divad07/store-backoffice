"use client";

import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Badge, PanelHeader } from "@/components/ui/panel";
import { countries } from "@/lib/countries";
import type { Address } from "@/lib/customers";

const FIELDS = ["recipient", "line1", "line2", "city", "region", "postalCode", "country"] as const;
type AddressField = (typeof FIELDS)[number];
/** An address while it is being edited: empty fields are empty text. */
export type AddressDraft = Record<AddressField, string> & { key: string; id?: string };

const MAX_ADDRESSES = 20;
let nextKey = 0;
const newKey = () => `a${++nextKey}`;

export const toDraft = (a: Address): AddressDraft => ({
  ...(Object.fromEntries(FIELDS.map((f) => [f, a[f] ?? ""])) as Record<AddressField, string>),
  key: newKey(),
  id: a.id,
});

/** The fields alone, as the API takes them. */
export const toJson = ({ key: _key, id: _id, ...fields }: AddressDraft) => fields;

export const emptyAddress = (country = ""): AddressDraft => ({ key: newKey(), recipient: "", line1: "", line2: "", city: "", region: "", postalCode: "", country });

/** The fields of one address. Also used for where an order goes. */
export function AddressFields({ address: a, onChange }: { address: AddressDraft; onChange: (patch: Partial<Record<AddressField, string>>) => void }) {
  const input = (field: AddressField, maxLength: number) => ({
    id: `${a.key}-${field}`,
    value: a[field],
    maxLength,
    // Staff type someone else's address here; the browser shouldn't offer their own.
    autoComplete: "off",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange({ [field]: e.target.value }),
  });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Street address" htmlFor={`${a.key}-line1`} required className="sm:col-span-2"><Input {...input("line1", 120)} /></Field>
      <Field label="Apartment, suite, floor" htmlFor={`${a.key}-line2`} optional><Input {...input("line2", 120)} /></Field>
      <Field label="City" htmlFor={`${a.key}-city`} required><Input {...input("city", 80)} /></Field>
      <Field label="State, province or region" htmlFor={`${a.key}-region`} optional><Input {...input("region", 80)} /></Field>
      <Field label="Postal code" htmlFor={`${a.key}-postalCode`} optional><Input {...input("postalCode", 20)} /></Field>
      <Field label="Country" htmlFor={`${a.key}-country`} required>
        <Select id={`${a.key}-country`} value={a.country} onChange={(e) => onChange({ country: e.target.value })}>
          <option value="">Choose a country</option>
          {countries().map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </Select>
      </Field>
      <Field label="Recipient" htmlFor={`${a.key}-recipient`} optional hint="Only if someone else receives the parcel.">
        <Input {...input("recipient", 120)} />
      </Field>
    </div>
  );
}

/** A customer's addresses; goes inside a panel or a dialog. The first is the default. */
export function AddressesEditor({ addresses, onChange }: { addresses: AddressDraft[]; onChange: (addresses: AddressDraft[]) => void }) {
  const change = (key: string, patch: Partial<Record<AddressField, string>>) => onChange(addresses.map((a) => (a.key === key ? { ...a, ...patch } : a)));
  const add = () => onChange([...addresses, emptyAddress(addresses[0]?.country)]);

  return (
    <>
      <PanelHeader
        title="Addresses"
        action={addresses.length < MAX_ADDRESSES && <Button type="button" variant="secondary" size="sm" onClick={add}><Plus aria-hidden />Add address</Button>}
      />
      {addresses.length === 0 && <p className="px-4 pb-5 pt-1 text-sm text-muted">No addresses yet.</p>}
      {addresses.map((a, i) => (
        <fieldset key={a.key} className="border-t border-line-soft p-4 pt-3 first-of-type:mt-3">
          <legend className="sr-only">Address {i + 1}</legend>
          <div className="mb-2 flex min-h-8 flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium">Address {i + 1}</h3>
            {i === 0 && addresses.length > 1 && <Badge>Default</Badge>}
            <div className="ml-auto flex gap-1">
              {i > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => onChange([a, ...addresses.filter((other) => other !== a)])}>Make default</Button>}
              <Button type="button" variant="ghost" size="sm" aria-label={`Remove address ${i + 1}`} onClick={() => onChange(addresses.filter((other) => other !== a))}>Remove</Button>
            </div>
          </div>
          <AddressFields address={a} onChange={(patch) => change(a.key, patch)} />
        </fieldset>
      ))}
    </>
  );
}
