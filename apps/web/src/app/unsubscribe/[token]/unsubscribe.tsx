"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";

interface Answer { store: string; subscribed: boolean }

/** Asks first: mail scanners open every link in an email, and that must not unsubscribe anyone. */
export function Unsubscribe({ token }: { token: string }) {
  const path = `/unsubscribe/${encodeURIComponent(token)}`;
  // Previews and test emails have this link.
  const example = token === "example";
  const [answer, setAnswer] = useState<Answer | null>(example ? { store: "the store", subscribed: true } : null);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (example) return;
    api<Answer>(path).then(setAnswer).catch((e) => (e instanceof ApiError && e.status === 404 ? setInvalid(true) : setError(true)));
  }, [path, example]);

  async function leave() {
    setBusy(true);
    setError(false);
    try {
      setAnswer(await api<Answer>(path, { method: "POST" }));
    } catch {
      setError(true);
    }
    setBusy(false);
  }

  if (invalid) {
    return (
      <div className="space-y-2">
        <h1 className="text-title">This link doesn&apos;t work</h1>
        <p className="text-sm text-muted">Part of it may be missing. Use the link at the bottom of the email again, or reply to the email and ask to be taken off the list.</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {error && <Alert tone="error">That didn&apos;t work. Reload the page and try again.</Alert>}
      {!answer ? !error && <p role="status" className="text-sm text-muted">Loading…</p> : answer.subscribed ? (
        <>
          <div>
            <h1 className="break-words text-title">Unsubscribe from {answer.store}?</h1>
            <p className="mt-1 text-sm text-muted">You won&apos;t get news and offers by email any more. You still get emails about your own orders.</p>
          </div>
          {example && <Alert>This link is from a test email, so the button does nothing.</Alert>}
          <Button type="button" size="lg" className="w-full" loading={busy} disabled={example} onClick={leave}>Unsubscribe</Button>
        </>
      ) : (
        <div role="status">
          <h1 className="text-title">You are unsubscribed</h1>
          <p className="mt-1 break-words text-sm text-muted">{answer.store} won&apos;t send you news and offers by email any more. You still get emails about your own orders.</p>
        </div>
      )}
    </div>
  );
}
