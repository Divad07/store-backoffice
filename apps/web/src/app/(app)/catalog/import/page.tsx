"use client";

import { Download, FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { catalogError } from "@/lib/catalog";

interface Result {
  applied: boolean;
  created: number;
  updated: number;
  unchanged: number;
  ignoredColumns: string[];
  errorCount: number;
  errors: { row: number | null; message: string }[];
  changes: { title: string; isNew: boolean; rows: number; newVariants: number }[];
}

const MAX_BYTES = 8 * 1024 * 1024;
const count = (n: number, one: string) => `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;

/** Choose a file → see what would change → import. */
export default function ImportPage() {
  const { me } = useSession();
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; data: Blob } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (me.permissions.catalog !== "edit") return <ModulePlaceholder moduleKey="catalog" />;

  async function send(data: Blob, apply: boolean) {
    setBusy(true);
    setError(null);
    try {
      setResult(await api<Result>(`/catalog/import${apply ? "?apply=true" : ""}`, { method: "POST", body: data, headers: { "Content-Type": "text/csv" } }));
    } catch (err) {
      setError(catalogError(err, "The file couldn't be read. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function choose(f: File) {
    setResult(null);
    setFile(null);
    if (f.size > MAX_BYTES) return setError("The file is larger than 8 MB. Split it into smaller files.");
    if (/\.xlsx?$/i.test(f.name)) return setError("That's an Excel file. In Excel, choose File → Save As → “CSV UTF-8 (Comma delimited)” and use that file.");
    // Read it once, so what gets imported is exactly what was checked.
    const data = new Blob([await f.arrayBuffer()]);
    setFile({ name: f.name, data });
    await send(data, false);
  }

  const changes = result ? result.created + result.updated : 0;

  return (
    <div className="mx-auto max-w-[860px] space-y-6">
      <div>
        <BackLink href="/catalog">Back to products</BackLink>
        <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.02em]">Import products</h1>
        <p className="mt-2 max-w-[68ch] text-[15px] text-ink-soft">Add or change many products at once with a spreadsheet saved as CSV. You see what will change before anything is saved.</p>
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      {result?.applied ? (
        <Panel className="space-y-4 p-6">
          <Alert tone="success">Import finished: {count(result.created, "product")} created and {result.updated} updated.</Alert>
          {result.created > 0 && <p className="text-sm text-ink-soft">New products are drafts unless the file says live. Images can&apos;t be imported: add them on each product.</p>}
          <div className="flex gap-2">
            <Button asChild><Link href="/catalog">See products</Link></Button>
            <Button variant="secondary" onClick={() => { setResult(null); setFile(null); }}>Import another file</Button>
          </div>
        </Panel>
      ) : (
        <>
          <Panel>
            <PanelHeader title="1. Choose a file" action={<Button variant="secondary" size="sm" asChild><a href="/api/catalog/import-template" download><Download aria-hidden />Template</a></Button>} />
            <div className="flex flex-wrap items-center gap-3 p-5">
              <input ref={picker} type="file" accept=".csv,text/csv,.xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void choose(f); }} />
              <Button variant={result ? "secondary" : "primary"} loading={busy && !result} disabled={busy} onClick={() => picker.current?.click()}>
                <FileSpreadsheet aria-hidden />{file ? "Choose another file" : "Choose a CSV file"}
              </Button>
              {file && <span className="min-w-0 truncate text-sm text-ink-soft">{file.name}</span>}
            </div>
            <ul className="list-disc space-y-1 border-t border-line-soft py-4 pl-10 pr-5 text-[13px] text-muted">
              <li>One row per variant. Rows with the same slug are one product.</li>
              <li>Existing products are matched by slug and variants by SKU. To change many at once, export, edit and import the same file.</li>
              <li>Nothing is deleted: products and variants that aren&apos;t in the file stay as they are.</li>
              <li>Leave out a column to keep those values. An empty cell clears the value.</li>
              <li>Categories and collections use their web address, with | between several: <code>tees|new-in</code></li>
            </ul>
          </Panel>

          {result && result.errorCount > 0 && (
            <Panel>
              <PanelHeader title={`${count(result.errorCount, "problem")} to fix`} description="Nothing was imported. Fix these in your spreadsheet, save it, and choose it again." />
              <ul className="max-h-96 overflow-y-auto">
                {result.errors.map((e, i) => (
                  <li key={i} className="flex gap-4 border-t border-line-soft px-5 py-2.5 text-sm first:border-t-0">
                    <span className="w-16 shrink-0 text-muted">{e.row ? `Row ${e.row}` : "File"}</span>
                    <span className="min-w-0 break-words">{e.message}</span>
                  </li>
                ))}
              </ul>
              {result.errorCount > result.errors.length && <p className="border-t border-line-soft px-5 py-3 text-[13px] text-muted">Showing the first {result.errors.length}.</p>}
            </Panel>
          )}

          {result && result.errorCount === 0 && (
            <Panel>
              <PanelHeader title="2. Check and import" description={`${result.created} new, ${result.updated} changed, ${result.unchanged} already up to date.`} />
              {result.ignoredColumns.length > 0 && <div className="px-5 pt-4"><Alert tone="warning">These columns aren&apos;t used: {result.ignoredColumns.join(", ")}.</Alert></div>}
              {changes > 0 && (
                <ul className="max-h-96 overflow-y-auto">
                  {result.changes.map((c, i) => (
                    <li key={i} className="flex items-center gap-3 border-t border-line-soft px-5 py-2.5 text-sm first:border-t-0">
                      <Badge tone={c.isNew ? "good" : "neutral"}>{c.isNew ? "New" : "Change"}</Badge>
                      <span className="min-w-0 flex-1 truncate font-medium">{c.title}</span>
                      <span className="shrink-0 text-muted">{count(c.rows, "row")}{!c.isNew && c.newVariants > 0 && `, ${count(c.newVariants, "new variant")}`}</span>
                    </li>
                  ))}
                </ul>
              )}
              {changes > result.changes.length && <p className="border-t border-line-soft px-5 py-3 text-[13px] text-muted">Showing the first {result.changes.length}.</p>}
              <div className="border-t border-line-soft p-5">
                {changes ? (
                  <Button loading={busy} onClick={() => file && void send(file.data, true)}>Import {count(changes, "product")}</Button>
                ) : (
                  <p className="text-sm text-muted">There is nothing to import: your catalog already matches this file.</p>
                )}
              </div>
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
