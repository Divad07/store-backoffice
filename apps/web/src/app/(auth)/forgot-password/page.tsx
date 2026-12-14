"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/form";
import { authClient } from "@/lib/auth-client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setBusy(false);
    // Same answer whether or not the email exists, so accounts can't be discovered here.
    if (error && error.status === 429) setError("Too many requests. Wait a minute and try again.");
    else setSent(true);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.015em]">Reset your password</h1>
        <p className="mt-2 text-[15px] text-muted">We&apos;ll email a link to choose a new one. The link works for 30 minutes.</p>
      </div>
      {sent ? (
        <Alert tone="success">If {email} belongs to a staff account, a reset link is on its way. Check your inbox and spam folder.</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-6" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Email" htmlFor="email">
            <Input id="email" type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!email.includes("@")}>
            Email me a reset link
          </Button>
        </form>
      )}
      <Link href="/login" className="inline-block text-sm font-semibold text-shelf hover:underline">Back to sign in</Link>
    </div>
  );
}
