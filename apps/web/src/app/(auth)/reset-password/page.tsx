"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/form";
import { authClient } from "@/lib/auth-client";

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPasswordForm />
    </Suspense>
  );
}

function ResetPasswordForm() {
  const params = useSearchParams();
  const token = params.get("token");
  const isInvite = params.get("invite") === "1";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const tooShort = password.length > 0 && password.length < 10;
  const mismatch = confirm.length > 0 && confirm !== password;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!token || tooShort || mismatch) return;
    setBusy(true);
    setError(null);
    const { error } = await authClient.resetPassword({ token, newPassword: password });
    setBusy(false);
    if (error) {
      setError(
        error.code === "INVALID_TOKEN"
          ? "This link has expired or was already used. Ask for a new one."
          : (error.message ?? "The password couldn't be saved. Try again."),
      );
      return;
    }
    window.location.assign("/login?reason=password-set");
  }

  if (!token) {
    return (
      <div className="space-y-6">
        <Alert tone="error">This link is missing its token. Open the link from your email again, or ask for a new one.</Alert>
        <Link href="/forgot-password" className="text-sm font-semibold text-shelf hover:underline">Ask for a new link</Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.015em]">{isInvite ? "Choose your password" : "Choose a new password"}</h1>
        <p className="mt-2 text-[15px] text-muted">
          {isInvite
            ? "Welcome to the back office. After this you'll set up two-step sign-in with an authenticator app."
            : "Saving a new password signs you out on every device."}
        </p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <Field label="New password" htmlFor="password" hint="At least 10 characters. A short sentence is easy to remember and hard to guess.">
        <Input id="password" type="password" autoComplete="new-password" autoFocus value={password} aria-invalid={tooShort} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field label="Type it again" htmlFor="confirm" hint={mismatch ? <span className="text-danger">The passwords don&apos;t match.</span> : undefined}>
        <Input id="confirm" type="password" autoComplete="new-password" value={confirm} aria-invalid={mismatch} onChange={(e) => setConfirm(e.target.value)} />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={busy} disabled={password.length < 10 || confirm !== password}>
        Save password
      </Button>
    </form>
  );
}
