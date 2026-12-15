/** Roughly how a page looks in Google, cut where Google usually cuts. */
export function SearchPreview({ title, description, path }: { title: string; description: string; path: string }) {
  const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).trimEnd()}…` : text);
  const summary = description.replace(/\s+/g, " ").trim();
  return (
    <div className="rounded-control border border-line bg-canvas px-4 py-3" aria-label="Preview in search results" role="group">
      <p className="truncate text-xs text-muted">{path}</p>
      <p className="mt-0.5 break-words text-base font-medium text-primary-strong">{cut(title.trim(), 60) || "Title"}</p>
      <p className="mt-0.5 break-words text-note text-ink-soft">{cut(summary, 160) || <span className="text-muted">Google picks a piece of the page when there is no description.</span>}</p>
    </div>
  );
}
