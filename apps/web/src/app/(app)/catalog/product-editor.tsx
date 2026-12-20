"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { SearchPreview } from "@/components/search-preview";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm, useToast } from "@/components/ui/feedback";
import { Alert, Field, Input, Select, Textarea } from "@/components/ui/form";
import { PageHeader, PageMessage, RecordSkeleton, SaveBar } from "@/components/ui/page";
import { Badge, Panel, PanelHeader, Rail, RailSection } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { catalogError, emptyVariant, groupTree, newKey, type Group, type OptionsDraft, type Product, type ProductImage } from "@/lib/catalog";
import { canView } from "@/lib/permissions";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { formatDateTime } from "@/lib/utils";
import { ProductImages } from "./product-images";
import { VariantsEditor } from "./variants-editor";
import { WriteWithAi } from "./write-with-ai";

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
      savedSku: v.sku,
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
    variants: form.variants.map(({ key: _, savedSku: __, ...v }) => ({ ...v, stock: whole(v.stock), weightGrams: whole(v.weightGrams) })),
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
  const confirm = useConfirm();
  const toast = useToast();
  const canEdit = me.permissions.catalog === "edit";
  const allowed = productId ? canView(me.permissions, "catalog") : canEdit;

  const [saved, setSaved] = useState<Product | null>(null);
  const [form, setForm] = useState<Form | null>(() => (productId ? null : { ...EMPTY, variants: [emptyVariant()] }));
  const [images, setImages] = useState<ProductImage[]>([]);
  const [groups, setGroups] = useState<Group[] | null>(null);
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

  const text = (f: "title" | "slug" | "description" | "seoTitle" | "seoDescription") => ({
    id: f,
    value: form?.[f] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change({ [f]: e.target.value }),
  });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={saved?.title ?? (productId ? "Product" : "New product")}
        badges={
          <>
            {saved && <Badge dot tone={saved.status === "live" ? "good" : "neutral"}>{saved.status === "live" ? "Active" : "Draft"}</Badge>}
            {!canEdit && <Badge>View only</Badge>}
          </>
        }
        description={!productId && "Create it as a draft first, then add images and put it live."}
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
        <form onSubmit={save} noValidate>
          <div className="record-grid">
            <div className="flex min-w-0 flex-col gap-4">
              <Panel>
                <PanelHeader title="Details" action={canEdit && <WriteWithAi title={form.title} current={form} onUse={change} />} />
                <fieldset disabled={!canEdit} className="space-y-4 p-4 pt-3">
                  <Field label="Title" htmlFor="title" required>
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
                <PanelHeader
                  className="max-sm:flex-col"
                  title="Search engines"
                  description="How the product looks in Google. Empty fields use the title and description."
                  action={canEdit && <WriteWithAi seoOnly title={form.title} current={form} onUse={change} />}
                />
                <fieldset disabled={!canEdit} className="space-y-4 p-4 pt-3">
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
                <p className="mt-2 text-note text-muted">{form.status === "live" ? "Customers can see and buy it." : "Only staff can see it."}</p>
              </RailSection>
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
              {saved && (
                <RailSection title="Record">
                  <dl className="space-y-1 text-note">
                    <div className="flex justify-between gap-3"><dt className="text-muted">Created</dt><dd>{formatDateTime(saved.createdAt)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-muted">Last saved</dt><dd>{formatDateTime(saved.updatedAt)}</dd></div>
                  </dl>
                </RailSection>
              )}
            </Rail>
          </div>

          {canEdit && (
            <SaveBar dirty={dirty} status={saved ? `Last saved ${formatDateTime(saved.updatedAt)}` : "Enter at least a title, price and SKU"}>
              {dirty && saved && <Button type="button" variant="secondary" disabled={busy} onClick={() => { show(saved); setError(null); }}>Discard</Button>}
              <Button type="submit" loading={busy} disabled={!dirty}>{saved ? "Save" : "Create product"}</Button>
            </SaveBar>
          )}
          {saved && canEdit && (
            <div className="mt-2 flex border-t border-line pt-4">
              <Button type="button" variant="danger-solid" disabled={busy} onClick={remove}><Trash2 aria-hidden />Delete product</Button>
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
    <RailSection title={title} action={canEdit && <Link href="/catalog/categories" target="_blank" className="text-note font-medium text-primary hover:underline">Manage</Link>}>
      <fieldset disabled={!canEdit} className="max-h-64 overflow-y-auto">
        <legend className="sr-only">{title}</legend>
        {rows === null && <p className="py-1 text-sm text-muted">Loading…</p>}
        {rows?.length === 0 && <p className="py-1 text-sm text-muted">None yet.</p>}
        {rows?.map(({ group, depth }) => (
          <label key={group.id} className="flex cursor-pointer items-center gap-2.5 py-1 text-sm" style={{ paddingLeft: depth * 18 }}>
            <input
              type="checkbox"
              checked={selected.includes(group.id)}
              onChange={(e) => onChange(e.target.checked ? [...selected, group.id] : selected.filter((id) => id !== group.id))}
            />
            {group.name}
          </label>
        ))}
      </fieldset>
    </RailSection>
  );
}

function NoEdit() {
  return <PageMessage title="You can't add products" href="/catalog" link="Back to products">Your role can look at the catalog but not change it. Ask the store owner if you need to.</PageMessage>;
}
