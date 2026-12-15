"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/** A screen that crashed. The menu around it keeps working. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div role="alert" className="mx-auto max-w-md py-20 text-center">
      <h1 className="text-section">This screen stopped working</h1>
      <p className="mt-1.5 text-sm text-muted">Nothing you saved is lost. Try again, and tell the store owner if it keeps happening.</p>
      <Button variant="secondary" className="mt-5" onClick={reset}>Try again</Button>
    </div>
  );
}
