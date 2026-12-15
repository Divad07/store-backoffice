"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { catalogError, emptyVariant, groupTree, newKey, type Group, type OptionsDraft, type Product, type ProductImage } from "@/lib/catalog";
import { canView } from "@/lib/permissions";
import { cn, formatDateTime } from "@/lib/utils";
import { ProductImages } from "./product-images";
import { VariantsEditor } from "./variants-editor";

interface Form extends OptionsDraft {
  title: string;
  slug: string;
  description: string;
  status: "draft" | "live";
  seoTitle: string;
  seoDescription: string;
  groupIds: string[];
}

const EMPTY: Omit<Form, "variants"> = { title: "", slug: "", description: "", status: "draft", seoTitle: "", seoDescription: "", groupIds: [], options: [] };

function toForm(p: Product): Form {
  return {
    title: p.title,
    slug: p.slug,
    description: p.description,
    status: p.status,
    seoTitle: p.seoTitle ?? "",
    seoDescription: p.seoDescription ?? "",
    groupIds: p.groupIds,
    options: p.options,
    variants: p.variants.map((v) => ({
      key: newKey(),
      id: v.id,
      sku: v.sku,
      optionValues: v.optionValues,
      price: v.price,
      compareAtPrice: v.compareAtPrice ?? "",
      stock: String(v.stock),
      weightGrams: v.weightGrams === null ? "" : String(v.weightGrams),
    })),
  };
}

/** A whole number, or null when the field is empty or holds something else. */
const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : null);

function toBody(form: Form) {
  return {
    ...form,
    slug: form.slug.trim() || undefined,
    variants: form.variants.map(({ key: _, ...v }) => ({ ...v, stock: whole(v.stock), weightGrams: whole(v.weightGrams) })),
  };
}

/** Catches what would be confusing to get back from the server. */
function firstProblem(form: Form): string | null {
  if (!form.title.trim()) return "Enter a title.";
  for (const o of form.options) {
    if (!o.name.trim()) return "Name every option, for example Size.";
    if (!o.values.length) return `Add at least one value to ${o.name}, or remove the option.`;
  }
  for (const v of form.variants) {
    const name = v.optionValues.join(" / ");
    const where = name ? ` for ${name}` : "";
    if (!v.price.trim()) return `Enter a price${where}.`;
    if (!v.sku.trim()) return `Enter a SKU${where}.`;
    if (whole(v.stock) === null) return `Enter the stock${where} as a whole number.`;
    if (v.weightGrams.trim() && whole(v.weightGrams) === null) return `Enter the weight${where} as a whole number of grams.`;
  }
  return null;
}

export function ProductEditor({ productId }: { productId: string | null }) {
  const { me } = useSession();
  const router = useRouter();
  const canEdit = me.permissions.catalog === "edit";
  const allowed = productId ? canView(me.permissions, "catalog") : canEdit;

  const [saved, setSaved] = useState<Product | null>(null);
  const [form, setForm] = useState<Form | null>(() => (productId ? null : { ...EMPTY, variants: [emptyVariant()] }));
  const [images, setImages] = useState<ProductImage[]>([]);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload?: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const messages = useRef<HTMLDivElement>(null);

  function show(p: Product) {
    setSaved(p);
    setForm(toForm(p));
    setDirty(false);
  }

  useEffect(() => {
    if (!allowed) return;
    api<Group[]>("/catalog/groups").then(setGroups).catch((e: Error) => setError({ text: e.message }));
    if (!productId) return;
    api<Product>(`/catalog/products/${productId}`)
      .then((p) => { show(p); setImages(p.images); })
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError({ text: (e as Error).message })));
    // Arriving from "New product": the notice was set before the address changed.
    if (sessionStorage.getItem("catalog.created") === productId) {
      sessionStorage.removeItem("catalog.created");
      setNotice("Product created. Now add its images.");
    }
  }, [productId, allowed]);

  // Closing the tab or reloading with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!allowed) return canView(me.permissions, "catalog") ? <NoEdit /> : <ModulePlaceholder moduleKey="catalog" />;
  if (missing) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold">This product doesn&apos;t exist any more</h1>
        <p className="mt-2 text-muted">Someone may have deleted it.</p>
        <Button asChild className="mt-6"><Link href="/catalog">Back to products</Link></Button>
      </div>
    );
  }

  function change(patch: Partial<Form>) {
    setForm((f) => f && { ...f, ...patch });
    setDirty(true);
    setNotice(null);
  }

  function fail(text: string, reload = false) {
    setError({ text, reload });
    messages.current?.scrollIntoView({ block: "center" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setNotice(null);
    setError(null);
    const problem = firstProblem(form);
    if (problem) return fail(problem);
    setBusy(true);
    try {
      if (saved) {
        show(await api<Product>(`/catalog/products/${saved.id}`, { method: "PUT", json: { ...toBody(form), updatedAt: saved.updatedAt } }));
        setNotice("Product saved.");
      } else {
        const created = await api<Product>("/catalog/products", { method: "POST", json: toBody(form) });
        setDirty(false);
        sessionStorage.setItem("catalog.created", created.id);
        router.replace(`/catalog/${created.id}`);
      }
    } catch (err) {
      fail(catalogError(err, "The product couldn't be saved. Try again."), err instanceof ApiError && err.code === "PRODUCT_CHANGED");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!saved) return;
    setBusy(true);
    try {
      await api(`/catalog/products/${saved.id}`, { method: "DELETE" });
      setDirty(false);
      router.replace("/catalog");
    } catch (err) {
      setBusy(false);
      fail(catalogError(err, "The product couldn't be deleted. Try again."));
    }
  }

  const text = (f: "title" | "slug" | "description" | "seoTitle" | "seoDescription") => ({
    id: f,
    value: form?.[f] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change({ [f]: e.target.value }),
  });

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <div>
        <BackLink href="/catalog">Back to products</BackLink>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-[28px] font-semibold tracking-[-0.02em]">{saved?.title ?? (productId ? "Product" : "New product")}</h1>
          {saved && <Badge tone={saved.status === "live" ? "good" : "neutral"}>{saved.status === "live" ? "Live" : "Draft"}</Badge>}
          {!canEdit && <Badge>View only</Badge>}
        </div>
      </div>

      <div ref={messages} className="space-y-3 empty:hidden">
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-semibold underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
        {notice && <Alert tone="success">{notice}</Alert>}
      </div>

      {!form ? (
        !error && <Panel><p className="px-5 py-6 text-sm text-muted">Loading product…</p></Panel>
      ) : (
        <form onSubmit={save} noValidate>
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0 space-y-6">
              <Panel>
                <PanelHeader title="Details" />
                <fieldset disabled={!canEdit} className="space-y-4 p-5">
                  <Field label="Title" htmlFor="title">
                    <Input {...text("title")} maxLength={200} placeholder="Classic tee" autoFocus={!productId} />
                  </Field>
                  <Field label="Description" htmlFor="description" hint="Shown on the product page. Plain text; leave an empty line between paragraphs.">
                    <Textarea {...text("description")} rows={6} maxLength={20000} />
                  </Field>
                </fieldset>
              </Panel>

              <ProductImages productId={saved?.id ?? null} images={images} onChange={setImages} canEdit={canEdit} />

              <VariantsEditor value={form} onChange={change} canEdit={canEdit} currency={me.currency} />

              <Panel>
                <PanelHeader title="Search engines" description="How the product looks in Google. Empty fields use the title and description." />
                <fieldset disabled={!canEdit} className="space-y-4 p-5">
                  <Field label="SEO title" htmlFor="seoTitle" hint={`${form.seoTitle.length} characters. Google shows about 60.`}>
                    <Input {...text("seoTitle")} maxLength={200} placeholder={form.title} />
                  </Field>
                  <Field label="SEO description" htmlFor="seoDescription" hint={`${form.seoDescription.length} characters. Google shows about 160.`}>
                    <Textarea {...text("seoDescription")} rows={3} maxLength={500} placeholder={form.description.slice(0, 160)} />
                  </Field>
                  <Field
                    label="Web address"
                    htmlFor="slug"
                    hint={saved?.status === "live" && form.slug !== saved.slug ? "Links to the old address will stop working." : productId ? "The last part of the product page's address." : "Leave empty to make it from the title."}
                  >
                    <div className="flex items-center gap-2">
                      <span className="shrink-0 text-sm text-muted">/products/</span>
                      <Input {...text("slug")} maxLength={100} />
                    </div>
                  </Field>
                </fieldset>
              </Panel>
            </div>

            <div className="space-y-6">
              <Panel>
                <PanelHeader title="Status" />
                <div className="p-5">
                  <Select aria-label="Status" value={form.status} disabled={!canEdit} onChange={(e) => change({ status: e.target.value as Form["status"] })}>
                    <option value="draft">Draft</option>
                    <option value="live">Live</option>
                  </Select>
                  <p className="mt-2 text-[13px] text-muted">{form.status === "live" ? "Customers can see and buy it." : "Only staff can see it."}</p>
                </div>
              </Panel>
              <GroupPicker
                title="Categories"
                rows={groups && groupTree(groups)}
                selected={form.groupIds}
                onChange={(groupIds) => change({ groupIds })}
                canEdit={canEdit}
              />
              <GroupPicker
                title="Collections"
                rows={groups && groups.filter((g) => g.kind === "collection").map((group) => ({ group, depth: 0 }))}
                selected={form.groupIds}
                onChange={(groupIds) => change({ groupIds })}
                canEdit={canEdit}
              />
              {saved && canEdit && (
                <Panel className="p-5">
                  {confirmDelete ? (
                    <div className="space-y-3 text-sm">
                      <p><strong className="font-semibold">Delete {saved.title}?</strong> Its variants, stock and images are deleted too. This can&apos;t be undone.</p>
                      <div className="flex gap-2">
                        <Button type="button" variant="danger" size="sm" loading={busy} onClick={remove}>Delete product</Button>
                        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmDelete(false)}>Keep it</Button>
                      </div>
                    </div>
                  ) : (
                    <Button type="button" variant="danger" size="sm" onClick={() => setConfirmDelete(true)}><Trash2 aria-hidden />Delete product</Button>
                  )}
                </Panel>
              )}
            </div>
          </div>

          {canEdit && (
            <div
              className={cn(
                "mt-6 flex items-center gap-3 rounded-[var(--radius-panel)] border border-line bg-surface px-4 py-3",
                dirty && "sticky bottom-4 z-20 shadow-[0_8px_24px_-12px_rgba(22,32,42,0.35)]",
              )}
            >
              <p className="min-w-0 truncate text-sm text-muted">{dirty ? "Unsaved changes" : saved ? `Last saved ${formatDateTime(saved.updatedAt)}` : ""}</p>
              <div className="ml-auto flex shrink-0 gap-2">
                {dirty && saved && <Button type="button" variant="ghost" disabled={busy} onClick={() => { show(saved); setError(null); }}>Discard</Button>}
                <Button type="submit" loading={busy} disabled={!dirty}>{saved ? "Save changes" : "Create product"}</Button>
              </div>
            </div>
          )}
        </form>
      )}
    </div>
  );
}

function GroupPicker({ title, rows, selected, onChange, canEdit }: {
  title: string;
  rows: { group: Group; depth: number }[] | null;
  selected: string[];
  onChange: (ids: string[]) => void;
  canEdit: boolean;
}) {
  return (
    <Panel>
      <PanelHeader title={title} action={canEdit && <Link href="/catalog/categories" target="_blank" className="text-sm font-semibold text-shelf hover:underline">Manage</Link>} />
      <fieldset disabled={!canEdit} className="max-h-64 overflow-y-auto px-5 py-3">
        <legend className="sr-only">{title}</legend>
        {rows === null && <p className="py-1 text-sm text-muted">Loading…</p>}
        {rows?.length === 0 && <p className="py-1 text-sm text-muted">None yet.</p>}
        {rows?.map(({ group, depth }) => (
          <label key={group.id} className="flex cursor-pointer items-center gap-2.5 py-1 text-sm" style={{ paddingLeft: depth * 18 }}>
            <input
              type="checkbox"
              className="size-4 accent-shelf"
              checked={selected.includes(group.id)}
              onChange={(e) => onChange(e.target.checked ? [...selected, group.id] : selected.filter((id) => id !== group.id))}
            />
            {group.name}
          </label>
        ))}
      </fieldset>
    </Panel>
  );
}

function NoEdit() {
  return (
    <div className="mx-auto max-w-xl py-16 text-center">
      <h1 className="text-xl font-semibold">You can&apos;t add products</h1>
      <p className="mt-2 text-muted">Your role can look at the catalog but not change it. Ask the store owner if you need to.</p>
      <Button asChild className="mt-6"><Link href="/catalog">Back to products</Link></Button>
    </div>
  );
}
