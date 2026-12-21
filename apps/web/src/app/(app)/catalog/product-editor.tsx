"use client";

import { Boxes, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { SearchPreview } from "@/components/search-preview";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Menu, MenuCheck, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { PageHeader, PageMessage, RecordSkeleton, UnsavedBar } from "@/components/ui/page";
import { Badge, Panel, PanelHeader, Rail, RailSection } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { catalogError, emptyVariant, groupTree, newKey, SALES_CHANNELS, type Group, type Labels, type OptionsDraft, type Product, type ProductImage, type SalesChannel } from "@/lib/catalog";
import { canView } from "@/lib/permissions";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { formatDateTime } from "@/lib/utils";
import { TagsField } from "../customers/tags-field";
import { ProductImages } from "./product-images";
import { ProductPreview } from "./product-preview";
import { InventoryPanel, PricingPanel, ShippingPanel } from "./variant-panels";
import { VariantsEditor } from "./variants-editor";
import { WriteWithAi } from "./write-with-ai";

interface Form extends OptionsDraft {
  title: string;
  slug: string;
  description: string;
  status: "draft" | "live";
  seoTitle: string;
  seoDescription: string;
  vendor: string;
  tags: string[];
  channels: SalesChannel[];
  groupIds: string[];
}

const EMPTY: Omit<Form, "variants"> = { title: "", slug: "", description: "", status: "draft", seoTitle: "", seoDescription: "", vendor: "", tags: [], channels: SALES_CHANNELS.map((c) => c.id), groupIds: [], options: [] };

function toForm(p: Product): Form {
  return {
    title: p.title,
    slug: p.slug,
    description: p.description,
    status: p.status,
    seoTitle: p.seoTitle ?? "",
    seoDescription: p.seoDescription ?? "",
    vendor: p.vendor ?? "",
    tags: p.tags,
    channels: p.channels,
    groupIds: p.groupIds,
    options: p.options,
    variants: p.variants.map((v) => ({
      key: newKey(),
      id: v.id,
      savedSku: v.sku,
      sku: v.sku,
      optionValues: v.optionValues,
      price: v.price,
      compareAtPrice: v.compareAtPrice ?? "",
      costPerItem: v.costPerItem ?? "",
      stock: String(v.stock),
      low: v.low,
      weightKg: v.weightGrams === null ? "" : String(v.weightGrams / 1000),
    })),
  };
}

/** A whole number, or null when the field is empty or holds something else. */
const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : null);

/** Grams from "0.4" kilograms, or null when the field is empty or holds something else. */
const grams = (kg: string) => (/^(\d+(\.\d{0,3})?|\.\d{1,3})$/.test(kg.trim()) ? Math.round(Number(kg) * 1000) : null);

function toBody(form: Form) {
  return {
    ...form,
    slug: form.slug.trim() || undefined,
    variants: form.variants.map(({ key: _, savedSku: __, low: ___, weightKg, ...v }) => ({ ...v, stock: whole(v.stock), weightGrams: grams(weightKg) })),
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
    if (v.weightKg.trim() && grams(v.weightKg) === null) return `Enter the weight${where} in kilograms, like 0.4 or 1.25.`;
  }
  return null;
}

export function ProductEditor({ productId }: { productId: string | null }) {
  const { me } = useSession();
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const canEdit = me.permissions.catalog === "edit";
  const allowed = productId ? canView(me.permissions, "catalog") : canEdit;

  const [saved, setSaved] = useState<Product | null>(null);
  const [form, setForm] = useState<Form | null>(() => (productId ? null : { ...EMPTY, variants: [emptyVariant()] }));
  const [images, setImages] = useState<ProductImage[]>([]);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [labels, setLabels] = useState<Labels>({ vendors: [], tags: [] });
  const [previewing, setPreviewing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload?: boolean } | null>(null);
  const [missing, setMissing] = useState(false);
  const messages = useRef<HTMLDivElement>(null);

  function show(p: Product) {
    setSaved(p);
    setForm(toForm(p));
    setDirty(false);
  }

  useEffect(() => {
    if (!allowed) return;
    api<Group[]>("/catalog/groups").then(setGroups).catch((e: Error) => setError({ text: e.message }));
    api<Labels>("/catalog/products/labels").then(setLabels).catch(() => undefined); // only suggestions
    if (!productId) return;
    api<Product>(`/catalog/products/${productId}`)
      .then((p) => { show(p); setImages(p.images); })
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setMissing(true) : setError({ text: (e as Error).message })));
  }, [productId, allowed]);

  useUnsavedWarning(dirty);

  if (!allowed) return canView(me.permissions, "catalog") ? <NoEdit /> : <ModulePlaceholder moduleKey="catalog" />;
  if (missing) return <PageMessage title="This product doesn't exist any more" href="/catalog" link="Back to products">Someone may have deleted it.</PageMessage>;

  function change(patch: Partial<Form>) {
    setForm((f) => f && { ...f, ...patch });
    setDirty(true);
  }

  function fail(text: string, reload = false) {
    setError({ text, reload });
    messages.current?.scrollIntoView({ block: "center" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setError(null);
    const problem = firstProblem(form);
    if (problem) return fail(problem);
    setBusy(true);
    try {
      if (saved) {
        show(await api<Product>(`/catalog/products/${saved.id}`, { method: "PUT", json: { ...toBody(form), updatedAt: saved.updatedAt } }));
        toast("Product saved.");
      } else {
        const created = await api<Product>("/catalog/products", { method: "POST", json: toBody(form) });
        setDirty(false);
        toast("Product created. Now add its images.");
        router.replace(`/catalog/${created.id}`);
      }
    } catch (err) {
      fail(catalogError(err, "The product couldn't be saved. Try again."), err instanceof ApiError && err.code === "PRODUCT_CHANGED");
    } finally {
      setBusy(false);
    }
  }

  async function duplicate() {
    if (!saved) return;
    if (dirty && !(await confirm({ title: "Duplicate without your changes?", text: "The copy is made from the last saved version, and the changes you haven't saved are lost.", confirm: "Duplicate", cancel: "Keep editing" }))) return;
    setBusy(true);
    setError(null);
    try {
      const copy = await api<Product>(`/catalog/products/${saved.id}/duplicate`, { method: "POST" });
      setDirty(false);
      toast("Copied as a draft with new SKUs and no stock.");
      router.push(`/catalog/${copy.id}`);
    } catch (err) {
      setBusy(false);
      fail(catalogError(err, "The product couldn't be duplicated. Try again."));
    }
  }

  async function remove() {
    if (!saved) return;
    if (!(await confirm({ title: `Delete ${saved.title}?`, text: "Its variants, stock and images are deleted too. This can't be undone.", confirm: "Delete product", cancel: "Keep it", danger: true }))) return;
    setBusy(true);
    try {
      await api(`/catalog/products/${saved.id}`, { method: "DELETE" });
      setDirty(false);
      toast(`${saved.title} is deleted.`);
      router.replace("/catalog");
    } catch (err) {
      setBusy(false);
      fail(catalogError(err, "The product couldn't be deleted. Try again."));
    }
  }

  const text = (f: "title" | "slug" | "description" | "seoTitle" | "seoDescription" | "vendor") => ({
    id: f,
    value: form?.[f] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change({ [f]: e.target.value }),
  });

  return (
    <div className="flex flex-col gap-4">
      {canEdit && dirty && (
        <UnsavedBar>
          {saved && <Button type="button" variant="inverse" disabled={busy} onClick={() => { show(saved); setError(null); }}>Discard</Button>}
          <Button type="submit" form="product" variant="inverse-primary" loading={busy}>{saved ? "Save" : "Create product"}</Button>
        </UnsavedBar>
      )}

      <PageHeader
        title={saved?.title ?? (productId ? "Product" : "New product")}
        badges={
          <>
            {saved && <Badge dot tone={saved.status === "live" ? "good" : "neutral"}>{saved.status === "live" ? "Active" : "Draft"}</Badge>}
            {!canEdit && <Badge>View only</Badge>}
          </>
        }
        description={!productId && "Create it as a draft first, then add images and put it live."}
        actions={saved && (
          <>
            {canEdit && <Button type="button" variant="secondary" disabled={busy} onClick={duplicate}>Duplicate</Button>}
            <Button type="button" variant="secondary" onClick={() => setPreviewing(true)}>Preview</Button>
            <Menu trigger={<Button type="button" variant="secondary" disabled={busy}>More actions</Button>}>
              <MenuItem asChild>
                {/* In a new tab, so nothing typed here is lost. */}
                <Link href={`/catalog/inventory?q=${encodeURIComponent(saved.title)}`} target="_blank"><Boxes aria-hidden />View inventory</Link>
              </MenuItem>
              {canEdit && (
                <>
                  <MenuSeparator />
                  <MenuItem danger onSelect={remove}><Trash2 aria-hidden />Delete product</MenuItem>
                </>
              )}
            </Menu>
          </>
        )}
      />

      <div ref={messages} className="empty:hidden">
        {error && (
          <Alert tone="error">
            {error.text}
            {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
          </Alert>
        )}
      </div>

      {!form ? (
        !error && <RecordSkeleton label="Loading product" />
      ) : (
        <form id="product" onSubmit={save} noValidate>
          <div className="record-grid">
            <div className="flex min-w-0 flex-col gap-4">
              <Panel>
                <fieldset disabled={!canEdit} className="space-y-3 p-4">
                  <Field label="Title" htmlFor="title">
                    <Input {...text("title")} required maxLength={200} placeholder="Classic tee" autoFocus={!productId} />
                  </Field>
                  <Field label="Description" htmlFor="description" action={canEdit && <WriteWithAi title={form.title} current={form} onUse={change} />}>
                    <Textarea {...text("description")} rows={4} maxLength={20000} />
                  </Field>
                </fieldset>
              </Panel>

              <ProductImages productId={saved?.id ?? null} images={images} onChange={setImages} canEdit={canEdit} />
              <PricingPanel variants={form.variants} onChange={(variants) => change({ variants })} canEdit={canEdit} currency={me.currency} />
              {!form.options.length && <InventoryPanel variant={form.variants[0]!} onChange={(v) => change({ variants: [v] })} canEdit={canEdit} />}
              <VariantsEditor value={form} onChange={change} canEdit={canEdit} currency={me.currency} />
              <ShippingPanel variants={form.variants} onChange={(variants) => change({ variants })} canEdit={canEdit} remind={saved !== null} />

              <Panel>
                <PanelHeader
                  className="max-sm:flex-col"
                  title="Search engines"
                  description="How the product looks in Google. Empty fields use the title and description."
                  action={canEdit && <WriteWithAi seoOnly title={form.title} current={form} onUse={change} />}
                />
                <fieldset disabled={!canEdit} className="space-y-3 p-4 pt-3">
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
                  <SearchPreview title={form.seoTitle || form.title} description={form.seoDescription || form.description} path={`/products/${form.slug.trim() || "…"}`} />
                </fieldset>
              </Panel>
            </div>

            <Rail>
              <RailSection title="Status">
                <Select aria-label="Status" value={form.status} disabled={!canEdit} onChange={(e) => change({ status: e.target.value as Form["status"] })}>
                  <option value="draft">Draft</option>
                  <option value="live">Active</option>
                </Select>
                <p className="mt-2 text-note text-muted">{visibility(form)}</p>
              </RailSection>
              <RailSection title="Sales channels">
                <fieldset disabled={!canEdit} className="space-y-2">
                  <legend className="sr-only">Sales channels</legend>
                  {SALES_CHANNELS.map((c) => (
                    <label key={c.id} className="flex cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={form.channels.includes(c.id)}
                        onChange={(e) => change({ channels: SALES_CHANNELS.map((x) => x.id).filter((id) => (id === c.id ? e.target.checked : form.channels.includes(id))) })}
                      />
                      {c.label}
                    </label>
                  ))}
                </fieldset>
              </RailSection>
              <RailSection title="Product organization">
                <div className="space-y-3">
                  <GroupField
                    label="Category"
                    none="Choose a category"
                    rows={groups && groupTree(groups)}
                    selected={form.groupIds}
                    onChange={(groupIds) => change({ groupIds })}
                    canEdit={canEdit}
                  />
                  <GroupField
                    label="Collections"
                    none="Choose collections"
                    rows={groups && groups.filter((g) => g.kind === "collection").map((group) => ({ group, depth: 0 }))}
                    selected={form.groupIds}
                    onChange={(groupIds) => change({ groupIds })}
                    canEdit={canEdit}
                  />
                  <Field label="Vendor" htmlFor="vendor">
                    <Input {...text("vendor")} list="vendors" maxLength={100} disabled={!canEdit} />
                    <datalist id="vendors">{labels.vendors.map((v) => <option key={v} value={v} />)}</datalist>
                  </Field>
                  <div className="space-y-1">
                    <p className="text-note font-medium text-ink">Tags</p>
                    <TagsField tags={form.tags} used={labels.tags} onChange={(tags) => change({ tags })} listId="product-tags" placeholder="Find or create tags" disabled={!canEdit} />
                  </div>
                </div>
              </RailSection>
            </Rail>
          </div>

          {(canEdit || saved) && (
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-line pt-4">
              {saved && canEdit && <Button type="button" variant="danger-solid" disabled={busy} onClick={remove}>Delete product</Button>}
              <p className="text-note text-muted max-sm:order-first max-sm:basis-full sm:ml-auto">
                {saved ? `Created ${formatDateTime(saved.createdAt)}. Last saved ${formatDateTime(saved.updatedAt)}.` : "Enter at least a title, price and SKU."}
              </p>
              {canEdit && <Button type="submit" className="max-sm:ml-auto" loading={busy} disabled={!dirty}>{saved ? "Save" : "Create product"}</Button>}
            </div>
          )}
        </form>
      )}

      {previewing && form && <ProductPreview form={form} images={images} currency={me.currency} onClose={() => setPreviewing(false)} />}
    </div>
  );
}

/** "Visible on Online Store and Instagram." */
function visibility({ status, channels }: Pick<Form, "status" | "channels">) {
  if (status !== "live") return "Only staff can see it.";
  if (!channels.length) return "Not visible on any sales channel.";
  return `Visible on ${SALES_CHANNELS.filter((c) => channels.includes(c.id)).map((c) => c.label).join(" and ")}.`;
}

/** Looks like the other dropdowns, but more than one can be chosen. */
function GroupField({ label, none, rows, selected, onChange, canEdit }: {
  label: string;
  /** Shown when nothing is chosen. */
  none: string;
  rows: { group: Group; depth: number }[] | null;
  selected: string[];
  onChange: (ids: string[]) => void;
  canEdit: boolean;
}) {
  const id = useId();
  const chosen = rows?.filter(({ group }) => selected.includes(group.id)).map(({ group }) => group.name).join(", ");
  return (
    <Field label={label} htmlFor={id} action={canEdit && <Link href="/catalog/categories" target="_blank" className="text-note font-medium text-primary hover:underline">Manage</Link>}>
      <Menu
        className="max-h-72 w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto"
        trigger={
          <button
            id={id}
            type="button"
            disabled={!canEdit || !rows}
            aria-label={`${label}: ${chosen || "none"}`}
            className="select-arrow h-8 w-full truncate rounded-control bg-field pl-3 pr-8 text-left text-sm text-ink shadow-[0_0_0_1px_var(--input-border)] focus-visible:shadow-focus focus-visible:outline-none disabled:bg-sunken disabled:text-muted disabled:shadow-[0_0_0_1px_var(--color-line)]"
          >
            {chosen || <span className="text-muted">{!rows ? "Loading…" : canEdit ? none : "None"}</span>}
          </button>
        }
      >
        {rows?.length === 0 && <p className="px-2.5 py-1.5 text-muted">None yet.</p>}
        {rows?.map(({ group, depth }) => (
          <MenuCheck
            key={group.id}
            depth={depth}
            checked={selected.includes(group.id)}
            onChange={(on) => onChange(on ? [...selected, group.id] : selected.filter((x) => x !== group.id))}
          >
            {group.name}
          </MenuCheck>
        ))}
      </Menu>
    </Field>
  );
}

function NoEdit() {
  return <PageMessage title="You can't add products" href="/catalog" link="Back to products">Your role can look at the catalog but not change it. Ask the store owner if you need to.</PageMessage>;
}
