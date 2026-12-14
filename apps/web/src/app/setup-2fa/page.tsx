"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { SessionProvider, signOutAndLeave, useSession } from "@/components/session-provider";
import { StoreMark } from "@/components/store-mark";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/form";
import { authClient } from "@/lib/auth-client";

export default function SetupTwoFactorPage() {
  return (
    <SessionProvider requireTwoFactorDone={false}>
      <div className="min-h-screen bg-canvas">
        <header className="flex h-16 items-center gap-3 border-b border-line bg-surface px-6">
          <StoreMark />
          <span className="text-[15px] font-semibold">Set up two-step sign-in</span>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => void signOutAndLeave()}>Log out</Button>
        </header>
        <main className="mx-auto max-w-[640px] px-6 py-10">
          <Setup />
        </main>
      </div>
    </SessionProvider>
  );
}

type Step = "password" | "scan" | "codes";

function Setup() {
  const { me } = useSession();
  const [step, setStep] = useState<Step>("password");
  const [password, setPassword] = useState("");
  const [uri, setUri] = useState("");
  const [qr, setQr] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (me.user.twoFactorEnabled) window.location.replace("/");
  }, [me.user.twoFactorEnabled]);

  useEffect(() => {
    if (uri) QRCode.toDataURL(uri, { margin: 1, width: 220, color: { dark: "#16202a", light: "#ffffff" } }).then(setQr);
  }, [uri]);

  const secret = uri ? new URL(uri).searchParams.get("secret") ?? "" : "";

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error } = await authClient.twoFactor.enable({ password });
    setBusy(false);
    if (error || !data || !("totpURI" in data)) {
      setError(error?.code === "INVALID_PASSWORD" ? "That password isn't right." : (error?.message ?? "Couldn't start setup. Try again."));
      return;
    }
    setPassword("");
    setUri(data.totpURI);
    setBackupCodes(data.backupCodes);
    setStep("scan");
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") });
    setBusy(false);
    if (error) {
      setError("That code isn't right. Make sure your phone's clock is set automatically, then type the newest code.");
      return;
    }
    setStep("codes");
  }

  function downloadCodes() {
    const text = `${me.storeName} back office backup codes for ${me.user.email}\nEach code works once.\n\n${backupCodes.join("\n")}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "backoffice-backup-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
    setSaved(true);
  }

  const stepIndex = { password: 1, scan: 2, codes: 3 }[step];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted">Step {stepIndex} of 3</p>
        <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.02em]">
          {step === "password" && "Confirm it's you"}
          {step === "scan" && "Connect your authenticator app"}
          {step === "codes" && "Save your backup codes"}
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">
          {step === "password" && "Every staff account signs in with a password and a code from an authenticator app such as Google Authenticator, Microsoft Authenticator or 1Password. Enter your password to begin."}
          {step === "scan" && "Scan the QR code with your authenticator app, then type the 6-digit code it shows."}
          {step === "codes" && "If you lose your phone, each of these codes lets you sign in once. Keep them somewhere safe, away from this computer."}
        </p>
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      {step === "password" && (
        <form onSubmit={start} className="space-y-5 rounded-[var(--radius-panel)] border border-line bg-surface p-6" noValidate>
          <Field label="Password" htmlFor="password">
            <Input id="password" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" loading={busy} disabled={!password}>Continue</Button>
        </form>
      )}

      {step === "scan" && (
        <form onSubmit={verify} className="grid gap-6 rounded-[var(--radius-panel)] border border-line bg-surface p-6 sm:grid-cols-[220px_minmax(0,1fr)]" noValidate>
          <div className="space-y-3">
            {qr ? <img src={qr} alt="QR code for your authenticator app" width={220} height={220} className="rounded-[var(--radius-control)] border border-line" /> : <div className="size-[220px] animate-pulse rounded bg-line-soft" />}
          </div>
          <div className="space-y-5">
            <div className="text-sm">
              <p className="font-semibold">Can&apos;t scan it?</p>
              <p className="mt-1 text-muted">Add an account in your app and type this key:</p>
              <code className="mt-2 block break-all rounded-[var(--radius-control)] bg-canvas px-3 py-2 text-[13px] font-semibold tracking-wider">{secret.match(/.{1,4}/g)?.join(" ")}</code>
            </div>
            <Field label="6-digit code" htmlFor="code">
              <Input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus value={code} onChange={(e) => setCode(e.target.value)} className="h-12 text-center text-xl font-semibold tracking-[0.3em]" />
            </Field>
            <Button type="submit" loading={busy} disabled={code.replace(/\s/g, "").length < 6}>Turn on two-step sign-in</Button>
          </div>
        </form>
      )}

      {step === "codes" && (
        <div className="space-y-5 rounded-[var(--radius-panel)] border border-line bg-surface p-6">
          <Alert tone="success">Two-step sign-in is on.</Alert>
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {backupCodes.map((c) => (
              <li key={c} className="whitespace-nowrap rounded-[var(--radius-control)] bg-canvas px-2 py-2 text-center text-sm font-semibold tracking-normal sm:px-3 sm:tracking-wider">{c}</li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={downloadCodes}>Download codes</Button>
            <Button variant="secondary" onClick={() => { void navigator.clipboard?.writeText(backupCodes.join("\n")); setSaved(true); }}>Copy codes</Button>
            <Button className="ml-auto" disabled={!saved} onClick={() => window.location.assign("/")}>Go to the dashboard</Button>
          </div>
          {!saved && <p className="text-[13px] text-muted">Download or copy the codes to continue.</p>}
        </div>
      )}
    </div>
  );
}
