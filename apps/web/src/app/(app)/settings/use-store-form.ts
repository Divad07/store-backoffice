"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { useToast } from "@/components/ui/feedback";
import { api, ApiError } from "@/lib/api";
import { useUnsavedWarning } from "@/lib/use-unsaved";

export interface StoreSettings {
  name: string;
  legalName: string | null;
  contactEmail: string | null;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  currency: string;
  timezone: string;
  shipsFrom: string | null;
  taxName: string | null;
  taxRate: string | null;
  taxId: string | null;
  updatedAt: string;
}
type Form = Record<Exclude<keyof StoreSettings, "updatedAt">, string>;
const FIELDS: (keyof Form)[] = ["name", "legalName", "contactEmail", "phone", "addressLine1", "addressLine2", "city", "region", "postalCode", "country", "currency", "timezone", "shipsFrom", "taxName", "taxRate", "taxId"];

const toForm = (s: StoreSettings): Form => Object.fromEntries(FIELDS.map((f) => [f, s[f] ?? ""])) as Form;

/** The store's settings as a form. Several screens each show some of the fields; saving always sends them all. */
export function useStoreForm(what: string) {
  const { me, refresh } = useSession();
  const toast = useToast();
  const [saved, setSaved] = useState<StoreSettings | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const allowed = me.permissions.settings === "edit";

  useEffect(() => {
    if (!allowed) return;
    api<StoreSettings>("/store-settings")
      .then((s) => { setSaved(s); setForm(toForm(s)); })
      .catch((e: Error) => setError(e.message));
  }, [allowed]);

  const dirty = saved && form ? FIELDS.some((f) => (saved[f] ?? "") !== form[f]) : false;
  useUnsavedWarning(dirty);

  const set = (f: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((cur) => (cur ? { ...cur, [f]: e.target.value } : cur));

  function discard() {
    if (saved) setForm(toForm(saved));
    setError(null);
  }

  /** True when it was saved. */
  async function save(e: React.FormEvent): Promise<boolean> {
    e.preventDefault();
    if (!form) return false;
    setBusy(true);
    setError(null);
    try {
      const body = Object.fromEntries(FIELDS.map((f) => [f, form[f].trim() === "" && f !== "name" ? null : form[f]]));
      const res = await api<{ settings: StoreSettings; changed: string[] }>("/store-settings", { method: "PUT", json: body });
      setSaved(res.settings);
      setForm(toForm(res.settings));
      toast(res.changed.length ? `${what} saved.` : "Nothing changed.");
      if (["name", "currency", "shipsFrom"].some((f) => res.changed.includes(f))) await refresh();
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message.replace(/^\w+: /, "").replace(/; \w+: /g, ". ") : `${what} couldn't be saved.`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { allowed, saved, form, error, busy, dirty, set, save, discard };
}
