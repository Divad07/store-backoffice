"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/form";
import { authClient } from "@/lib/auth-client";

const REASONS: Record<string, { tone: "info" | "warning"; text: string }> = {
  "signed-out": { tone: "info", text: "You're signed out." },
  idle: { tone: "warning", text: "You were signed out after 30 minutes without activity. Sign in again to continue." },
  expired: { tone: "warning", text: "Your session has ended. Sign in again to continue." },
  disabled: { tone: "warning", text: "This account can't use the back office right now. Ask the store owner." },
  "password-set": { tone: "info", text: "Your password is set. Sign in with it now." },
};

/** Only allow redirects to paths inside the back office. */
function safeNext(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/";
}

export function LoginForm() {
  const params = useSearchParams();
  const reason = REASONS[params.get("reason") ?? ""];
  const next = safeNext(params.get("next"));

  const [step, setStep] = useState<"password" | "code">("password");
  const [useBackup, setUseBackup] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { data, error } = await authClient.signIn.email({ email, password });
    setBusy(false);
    if (error) {
      setError(error.message ?? "Sign-in failed. Try again.");
      return;
    }
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      setPassword("");
      setStep("code");
      return;
    }
    window.location.assign(next);
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const clean = code.replace(/\s/g, "");
    const { error } = useBackup
      ? await authClient.twoFactor.verifyBackupCode({ code: clean })
      : await authClient.twoFactor.verifyTotp({ code: clean });
    setBusy(false);
    if (error) {
      if (error.code === "INVALID_TWO_FACTOR_COOKIE") {
        setStep("password");
        setCode("");
        setError("That took too long. Enter your password again.");
        return;
      }
      setError(useBackup ? "That backup code isn't valid." : "That code isn't right. Check the time on your phone and try the newest code.");
      return;
    }
    window.location.assign(next);
  }

  if (step === "code") {
    return (
      <form onSubmit={submitCode} className="space-y-6" noValidate>
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.015em]">Enter your sign-in code</h1>
          <p className="mt-2 text-[15px] text-muted">
            {useBackup
              ? "Type one of the backup codes you saved when you set up two-step sign-in. Each code works once."
              : <>Open your authenticator app and type the 6-digit code for <span className="font-semibold text-ink">{email}</span>.</>}
          </p>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label={useBackup ? "Backup code" : "6-digit code"} htmlFor="code">
          <Input
            id="code"
            name="code"
            autoFocus
            autoComplete="one-time-code"
            inputMode={useBackup ? "text" : "numeric"}
            pattern={useBackup ? undefined : "[0-9 ]*"}
            maxLength={useBackup ? 32 : 7}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="h-12 text-center text-xl font-semibold tracking-[0.3em]"
            required
          />
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={code.replace(/\s/g, "").length < 6}>
          Verify and sign in
        </Button>
        <div className="flex items-center justify-between text-sm">
          <button type="button" className="font-semibold text-shelf hover:underline" onClick={() => { setUseBackup(!useBackup); setCode(""); setError(null); }}>
            {useBackup ? "Use authenticator code" : "Use a backup code"}
          </button>
          <button type="button" className="text-muted hover:text-ink" onClick={() => { setStep("password"); setCode(""); setError(null); }}>
            Back
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={submitPassword} className="space-y-6" noValidate>
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.015em]">Sign in to the back office</h1>
        <p className="mt-2 text-[15px] text-muted">Use the email your store owner invited.</p>
      </div>
      {reason && <Alert tone={reason.tone}>{reason.text}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} required />
      </Field>
      <Field
        label="Password"
        htmlFor="password"
        action={<Link href="/forgot-password" className="text-[13px] font-semibold text-shelf hover:underline">Forgot password?</Link>}
      >
        <Input id="password" name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!email || !password}>
        Continue
      </Button>
      <p className="text-[13px] text-muted">After your password you&apos;ll be asked for a code from your authenticator app.</p>
    </form>
  );
}
