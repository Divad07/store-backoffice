"use client";

import { Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Field, Select, Textarea } from "@/components/ui/form";
import { api } from "@/lib/api";
import { catalogError } from "@/lib/catalog";

const FIELDS = [
  { key: "description", label: "Description" },
  { key: "seoTitle", label: "SEO title" },
  { key: "seoDescription", label: "SEO description" },
] as const;
type Key = (typeof FIELDS)[number]["key"];
type Texts = Record<Key, string>;

/**
 * Suggests texts for the product form. Staff pick which ones to use; saving the product stays a separate step.
 * `seoOnly` offers just the two SEO texts, and starts from the description that is already there.
 */
export function WriteWithAi({ title, current, onUse, seoOnly = false }: { title: string; current: Texts; onUse: (texts: Partial<Texts>) => void; seoOnly?: boolean }) {
  const fields = seoOnly ? FIELDS.filter((f) => f.key !== "description") : FIELDS;
  const [open, setOpen] = useState(false);
  // Null until someone types.
  const [typedFacts, setFacts] = useState<string | null>(null);
  const facts = typedFacts ?? (seoOnly ? current.description.trim().slice(0, 2000) : "");
  const [tone, setTone] = useState("friendly");
  const [result, setResult] = useState<(Texts & { sample: boolean }) | null>(null);
  const [chosen, setChosen] = useState<Key[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An answer that comes after the dialog was closed is dropped.
  const request = useRef(0);

  function close() {
    request.current++;
    setOpen(false);
    setBusy(false);
    setResult(null);
    setError(null);
  }

  async function write() {
    const id = ++request.current;
    setBusy(true);
    setError(null);
    try {
      const texts = await api<Texts & { sample: boolean }>("/catalog/product-text", { method: "POST", json: { title, facts, tone } });
      if (id !== request.current) return;
      setResult(texts);
      // Fields that already have a text are only replaced when someone ticks them.
      setChosen(fields.filter((f) => texts[f.key] && !current[f.key].trim()).map((f) => f.key));
    } catch (err) {
      if (id === request.current) setError(catalogError(err, "The AI couldn't answer. Try again in a moment."));
    } finally {
      if (id === request.current) setBusy(false);
    }
  }

  function use() {
    if (!result) return;
    onUse(Object.fromEntries(chosen.map((key) => [key, result[key]])));
    close();
  }

  const ready = title.trim() !== "";

  return (
    <>
      <Button type="button" variant="secondary" size="sm" disabled={!ready} title={ready ? undefined : "Enter a title first"} onClick={() => setOpen(true)}>
        <Sparkles aria-hidden />Write with AI
      </Button>
      {open && (
        <Dialog
          title={seoOnly ? "Write SEO texts with AI" : "Write with AI"}
          description={`For ${title.trim()}`}
          size="md"
          onClose={close}
          footer={result ? (
            <>
              <Button type="button" variant="ghost" className="mr-auto" disabled={busy} onClick={() => { setResult(null); setError(null); }}>Change the facts</Button>
              <Button type="button" variant="secondary" loading={busy} onClick={write}>Try again</Button>
              <Button type="button" disabled={busy || !chosen.length} onClick={use}>Use selected</Button>
            </>
          ) : (
            <>
              <Button type="button" variant="secondary" onClick={close}>Cancel</Button>
              <Button type="button" loading={busy} onClick={write}>{busy ? "Writing…" : "Write"}</Button>
            </>
          )}
        >
          <div className="space-y-4">
            {error && <Alert tone="error">{error}</Alert>}
            {result ? (
              <>
                {result.sample
                  ? <Alert tone="warning">This is an example, not written by AI: no AI account is connected yet.</Alert>
                  : <Alert tone="info">AI can make mistakes. Check that everything is true before you use it.</Alert>}
                {fields.map(({ key, label }) => (
                  <label key={key} className="flex cursor-pointer gap-3 rounded-control border border-line p-3 text-sm">
                    <input type="checkbox" className="mt-0.5" checked={chosen.includes(key)} disabled={busy} onChange={(e) => setChosen((list) => (e.target.checked ? [...list, key] : list.filter((k) => k !== key)))} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{label}</span>
                      {current[key].trim() && <span className="block text-note text-warning">Replaces the text you have now</span>}
                      <span className="mt-1 block whitespace-pre-wrap break-words text-ink-soft">{result[key]}</span>
                    </span>
                  </label>
                ))}
              </>
            ) : (
              <>
                <Field label="Facts about the product" htmlFor="ai-facts" optional hint="Material, size, what it is for. The AI is told to use only the title and these facts. They are sent to Google, so leave out customer details and anything confidential.">
                  <Textarea id="ai-facts" rows={5} maxLength={2000} value={facts} disabled={busy} onChange={(e) => setFacts(e.target.value)} placeholder="100% cotton, machine washable, regular fit" />
                </Field>
                <Field label="Tone" htmlFor="ai-tone">
                  <Select id="ai-tone" value={tone} disabled={busy} onChange={(e) => setTone(e.target.value)}>
                    <option value="friendly">Friendly</option>
                    <option value="professional">Professional</option>
                    <option value="playful">Playful</option>
                  </Select>
                </Field>
              </>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
