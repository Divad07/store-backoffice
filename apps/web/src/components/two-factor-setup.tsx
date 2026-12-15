"use client";

import { Mail, MessageSquare, Smartphone } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { useResendCooldown } from "@/lib/email-code";

export type TwoFactorMethod = "email" | "sms" | "totp";

type Step = "choose" | "code-details" | "code-verify" | "totp-password" | "totp-scan" | "totp-codes";

const message = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

/**
 * Choose, or change, how you get your sign-in code: email, text message or an authenticator app.
 * Used on first sign-in (/setup-2fa) and from the profile page. Nothing changes until the person
 * types back a code that reached the new email, phone or app.
 */
export function TwoFactorSetup({ onDone, onCancel }: { onDone: (method: TwoFactorMethod) => void; onCancel?: () => void }) {
  const { me } = useSession();
  const current = me.user.twoFactorEnabled ? me.user.twoFactorMethod : null;

  const [step, setStep] = useState<Step>("choose");
  const [method, setMethod] = useState<TwoFactorMethod>("email");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [uri, setUri] = useState("");
  const [qr, setQr] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cooldown = useResendCooldown();

  useEffect(() => {
    if (uri) QRCode.toDataURL(uri, { margin: 1, width: 220, color: { dark: "#16202a", light: "#ffffff" } }).then(setQr);
  }, [uri]);
  const secret = uri ? new URL(uri).searchParams.get("secret") ?? "" : "";
  const cleanCode = code.replace(/\s/g, "");

  function go(next: Step) {
    setError(null);
    setNotice(null);
    setCode("");
    setStep(next);
  }

  function pick(m: TwoFactorMethod) {
    setMethod(m);
    go(m === "totp" ? "totp-password" : "code-details");
  }

  // --- Email or SMS ---
  async function startCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ sentTo: string }>("/me/two-factor/start", {
        method: "POST",
        json: { method, password, phoneNumber: method === "sms" ? phone : undefined },
      });
      setPassword("");
      setSentTo(res.sentTo);
      go("code-verify");
      cooldown.start();
    } catch (err) {
      setError(message(err, "We couldn't send the code. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function resendCode() {
    setBusy(true);
    setError(null);
    try {
      await api("/me/two-factor/resend", { method: "POST" });
      setCode("");
      setNotice("New code sent. Only the newest code works.");
      cooldown.start();
    } catch (err) {
      setError(message(err, "We couldn't send the code. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function confirmCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api("/me/two-factor/confirm", { method: "POST", json: { code: cleanCode } });
      onDone(method);
    } catch (err) {
      setError(message(err, "That code didn't work. Try again."));
    } finally {
      setBusy(false);
    }
  }

  // --- Authenticator app ---
  async function startTotp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error } = await authClient.twoFactor.enable({ password });
    setBusy(false);
    if (error || !data || !("totpURI" in data) || !data.totpURI) {
      setError(error?.code === "INVALID_PASSWORD" ? "That password isn't right." : (error?.message ?? "Couldn't start setup. Try again."));
      return;
    }
    setPassword("");
    setUri(data.totpURI);
    setBackupCodes(data.backupCodes ?? []);
    go("totp-scan");
  }

  async function verifyTotp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await authClient.twoFactor.verifyTotp({ code: cleanCode });
    setBusy(false);
    if (error) {
      setError("That code isn't right. Make sure your phone's clock is set automatically, then type the newest code.");
      return;
    }
    go("totp-codes");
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

  const heading: Record<Step, string> = {
    choose: current ? "Choose a new sign-in method" : "How do you want to get your sign-in codes?",
    "code-details": method === "sms" ? "Get codes by text message" : "Get codes by email",
    "code-verify": method === "sms" ? "Check your phone" : "Check your email",
    "totp-password": "Use an authenticator app",
    "totp-scan": "Connect your authenticator app",
    "totp-codes": "Save your backup codes",
  };
  const intro: Record<Step, React.ReactNode> = {
    choose: "After your password, you'll type a 6-digit code. Choose where it comes from.",
    "code-details":
      method === "sms"
        ? "Enter your mobile number. We'll text a code to check it, then text a new code every time you sign in. Your carrier's message rates may apply."
        : <>We&apos;ll send a code to <span className="font-semibold text-ink">{me.user.email}</span> to check it, then a new code every time you sign in.</>,
    "code-verify": <>We sent a 6-digit code to <span className="font-semibold text-ink">{sentTo}</span>. It expires in 5 minutes.</>,
    "totp-password": "Use an app such as Google Authenticator, Microsoft Authenticator or 1Password. Enter your password to begin.",
    "totp-scan": "Scan the QR code with your authenticator app, then type the 6-digit code it shows.",
    "totp-codes": "If you lose your phone, each of these codes lets you sign in once. Keep them somewhere safe, away from this computer.",
  };

  const back = (
    <Button type="button" variant="ghost" onClick={() => go("choose")}>
      Back
    </Button>
  );
  const box = "space-y-5 rounded-[var(--radius-panel)] border border-line bg-surface p-6";

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[22px] font-semibold tracking-[-0.02em]">{heading[step]}</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{intro[step]}</p>
      </div>

      {notice && !error && <Alert tone="info">{notice}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}

      {step === "choose" && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <MethodCard
              icon={<Mail aria-hidden />}
              title="Email"
              text={`A code sent to ${me.user.email} each time you sign in.`}
              current={current === "email"}
              onClick={() => pick("email")}
            />
            <MethodCard
              icon={<MessageSquare aria-hidden />}
              title="Text message (SMS)"
              text={current === "sms" ? `Codes go to ${me.user.phoneHint}. Pick this to use a different number.` : "A code texted to your mobile each time you sign in."}
              current={current === "sms"}
              allowCurrent
              onClick={() => pick("sms")}
            />
            <MethodCard
              icon={<Smartphone aria-hidden />}
              title="Authenticator app"
              badge="Most secure"
              text="Your phone shows the code, even offline. Someone who gets into your email or phone number still can't sign in."
              current={current === "totp"}
              onClick={() => pick("totp")}
            />
          </div>
          {onCancel && (
            <Button variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      )}

      {step === "code-details" && (
        <form onSubmit={startCode} className={box} noValidate>
          {method === "sms" && (
            <Field label="Mobile number" htmlFor="tf-phone" hint="Include your country code, for example +1 555 123 4567.">
              <Input id="tf-phone" type="tel" autoComplete="tel" autoFocus value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 123 4567" />
            </Field>
          )}
          <Field label="Your password" htmlFor="tf-password">
            <Input id="tf-password" type="password" autoComplete="current-password" autoFocus={method === "email"} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <div className="flex items-center gap-3">
            <Button type="submit" loading={busy} disabled={!password || (method === "sms" && phone.replace(/\D/g, "").length < 8)}>
              {method === "sms" ? "Text me a code" : "Email me a code"}
            </Button>
            {back}
          </div>
        </form>
      )}

      {step === "code-verify" && (
        <form onSubmit={confirmCode} className={box} noValidate>
          <Field label="6-digit code" htmlFor="tf-code">
            <Input id="tf-code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus value={code} onChange={(e) => setCode(e.target.value)} className="h-12 text-center text-xl font-semibold tracking-[0.3em]" />
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" loading={busy} disabled={cleanCode.length < 6}>
              {current ? "Confirm and switch" : "Turn on two-step sign-in"}
            </Button>
            <Button type="button" variant="secondary" disabled={busy || cooldown.left > 0} onClick={() => void resendCode()}>
              {cooldown.left > 0 ? `Send a new code (${cooldown.left}s)` : "Send a new code"}
            </Button>
            {back}
          </div>
        </form>
      )}

      {step === "totp-password" && (
        <form onSubmit={startTotp} className={box} noValidate>
          <Field label="Your password" htmlFor="tf-totp-password">
            <Input id="tf-totp-password" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <div className="flex items-center gap-3">
            <Button type="submit" loading={busy} disabled={!password}>Continue</Button>
            {back}
          </div>
        </form>
      )}

      {step === "totp-scan" && (
        <form onSubmit={verifyTotp} className="grid gap-6 rounded-[var(--radius-panel)] border border-line bg-surface p-6 sm:grid-cols-[220px_minmax(0,1fr)]" noValidate>
          <div>
            {qr ? <img src={qr} alt="QR code for your authenticator app" width={220} height={220} className="rounded-[var(--radius-control)] border border-line" /> : <div className="size-[220px] animate-pulse rounded bg-line-soft" />}
          </div>
          <div className="space-y-5">
            <div className="text-sm">
              <p className="font-semibold">Can&apos;t scan it?</p>
              <p className="mt-1 text-muted">Add an account in your app and type this key:</p>
              <code className="mt-2 block break-all rounded-[var(--radius-control)] bg-canvas px-3 py-2 text-[13px] font-semibold tracking-wider">{secret.match(/.{1,4}/g)?.join(" ")}</code>
            </div>
            <Field label="6-digit code" htmlFor="tf-totp-code">
              <Input id="tf-totp-code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus value={code} onChange={(e) => setCode(e.target.value)} className="h-12 text-center text-xl font-semibold tracking-[0.3em]" />
            </Field>
            <Button type="submit" loading={busy} disabled={cleanCode.length < 6}>
              {current ? "Confirm and switch" : "Turn on two-step sign-in"}
            </Button>
          </div>
        </form>
      )}

      {step === "totp-codes" && (
        <div className={box}>
          <Alert tone="success">{current ? "You now sign in with your authenticator app." : "Two-step sign-in is on."}</Alert>
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {backupCodes.map((c) => (
              <li key={c} className="whitespace-nowrap rounded-[var(--radius-control)] bg-canvas px-2 py-2 text-center text-sm font-semibold tracking-normal sm:px-3 sm:tracking-wider">{c}</li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={downloadCodes}>Download codes</Button>
            <Button variant="secondary" onClick={() => { void navigator.clipboard?.writeText(backupCodes.join("\n")); setSaved(true); }}>Copy codes</Button>
            <Button className="ml-auto" disabled={!saved} onClick={() => onDone("totp")}>Done</Button>
          </div>
          {!saved && <p className="text-[13px] text-muted">Download or copy the codes to continue.</p>}
        </div>
      )}
    </div>
  );
}

function MethodCard({
  icon,
  title,
  text,
  badge,
  current,
  allowCurrent,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  badge?: string;
  current?: boolean;
  allowCurrent?: boolean;
  onClick: () => void;
}) {
  const disabled = current && !allowCurrent;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex flex-col items-start gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-5 text-left transition-colors hover:border-shelf hover:bg-canvas focus-visible:outline-2 focus-visible:outline-shelf disabled:cursor-default disabled:hover:border-line disabled:hover:bg-surface [&_svg]:size-5 [&_svg]:text-shelf"
    >
      <span className="flex w-full flex-wrap items-center gap-2">
        {icon}
        <span className="text-[15px] font-semibold">{title}</span>
      </span>
      {(current || badge) && (
        <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${current ? "bg-shelf text-white" : "bg-canvas text-shelf"}`}>
          {current ? "Current" : badge}
        </span>
      )}
      <span className="text-sm leading-relaxed text-ink-soft">{text}</span>
    </button>
  );
}
