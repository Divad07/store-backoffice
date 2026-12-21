"use client";

import { Download, FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { customerError } from "@/lib/customers";

interface Result {
  applied: boolean;
  created: number;
  updated: number;
  unchanged: number;
  ignoredColumns: string[];
  errorCount: number;
  errors: { row: number | null; message: string }[];
  /** `detail` is shown on the right. */
  changes: { title: string; isNew: boolean; detail: string | null }[];
}

const MAX_BYTES = 8 * 1024 * 1024;
const count = (n: number, one: string) => `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;

/** Choose a file → see what would change → import. The API has `/import` and `/import-template` under `path`. */
export function CsvImport({ noun, path, listHref, rules, createdNote }: {
  /** One of what is imported, like "product". */
  noun: string;
  path: string;
  listHref: string;
  /** How the file is read, one line each. */
  rules: React.ReactNode[];
  /** Shown after an import that added some. */
  createdNote?: React.ReactNode;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; data: Blob } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(data: Blob, apply: boolean) {
    setBusy(true);
    setError(null);
    try {
      setResult(await api<Result>(`${path}/import${apply ? "?apply=true" : ""}`, { method: "POST", body: data, headers: { "Content-Type": "text/csv" } }));
    } catch (err) {
      setError(customerError(err, "The file couldn't be read. Try again."));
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
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-4">
      <PageHeader title={`Import ${noun}s`} description={`Add or change many ${noun}s at once with a spreadsheet saved as CSV. You see what will change before anything is saved.`} />

      {error && <Alert tone="error">{error}</Alert>}

      {result?.applied ? (
        <Panel className="space-y-4 p-4">
          <Alert tone="success">Import finished: {count(result.created, noun)} created and {result.updated} updated.</Alert>
          {result.created > 0 && createdNote && <p className="text-sm text-ink-soft">{createdNote}</p>}
          <div className="flex gap-2">
            <Button asChild><Link href={listHref}>See {noun}s</Link></Button>
            <Button variant="secondary" onClick={() => { setResult(null); setFile(null); }}>Import another file</Button>
          </div>
        </Panel>
      ) : (
        <>
          <Panel>
            <PanelHeader title="1. Choose a file" action={<Button variant="secondary" size="sm" asChild><a href={`/api${path}/import-template`} download><Download aria-hidden />Template</a></Button>} />
            <div className="flex flex-wrap items-center gap-3 p-4 pt-3">
              <input ref={picker} type="file" accept=".csv,text/csv,.xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void choose(f); }} />
              <Button variant={result ? "secondary" : "primary"} loading={busy && !result} disabled={busy} onClick={() => picker.current?.click()}>
                <FileSpreadsheet aria-hidden />{file ? "Choose another file" : "Choose a CSV file"}
              </Button>
              {file && <span className="min-w-0 truncate text-sm text-ink-soft">{file.name}</span>}
            </div>
            <ul className="list-disc space-y-1 border-t border-line-soft py-4 pl-10 pr-4 text-note text-muted">
              {rules.map((rule, i) => <li key={i}>{rule}</li>)}
            </ul>
          </Panel>

          {result && result.errorCount > 0 && (
            <Panel>
              <PanelHeader title={`${count(result.errorCount, "problem")} to fix`} description="Nothing was imported. Fix these in your spreadsheet, save it, and choose it again." />
              <ul className="mt-3 max-h-96 divide-y divide-line-soft overflow-y-auto border-t border-line">
                {result.errors.map((e, i) => (
                  <li key={i} className="flex gap-4 px-4 py-2.5 text-sm">
                    <span className="w-16 shrink-0 text-muted">{e.row ? `Row ${e.row}` : "File"}</span>
                    <span className="min-w-0 break-words">{e.message}</span>
                  </li>
                ))}
              </ul>
              {result.errorCount > result.errors.length && <p className="border-t border-line-soft px-4 py-3 text-note text-muted">Showing the first {result.errors.length}.</p>}
            </Panel>
          )}

          {result && result.errorCount === 0 && (
            <Panel>
              <PanelHeader title="2. Check and import" description={`${result.created} new, ${result.updated} changed, ${result.unchanged} already up to date.`} />
              {result.ignoredColumns.length > 0 && <div className="px-4 pt-4"><Alert tone="warning">These columns aren&apos;t used: {result.ignoredColumns.join(", ")}.</Alert></div>}
              {changes > 0 && (
                <ul className="mt-3 max-h-96 divide-y divide-line-soft overflow-y-auto border-t border-line">
                  {result.changes.map((c, i) => (
                    <li key={i} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <Badge tone={c.isNew ? "good" : "neutral"}>{c.isNew ? "New" : "Change"}</Badge>
                      <span className="min-w-0 flex-1 truncate font-medium">{c.title}</span>
                      <span className="max-w-[50%] shrink-0 truncate text-muted">{c.detail}</span>
                    </li>
                  ))}
                </ul>
              )}
              {changes > result.changes.length && <p className="border-t border-line-soft px-4 py-3 text-note text-muted">Showing the first {result.changes.length}.</p>}
              <div className="border-t border-line-soft p-4">
                {changes ? (
                  <Button loading={busy} onClick={() => file && void send(file.data, true)}>Import {count(changes, noun)}</Button>
                ) : (
                  <p className="text-sm text-muted">There is nothing to import: your {noun}s already match this file.</p>
                )}
              </div>
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
