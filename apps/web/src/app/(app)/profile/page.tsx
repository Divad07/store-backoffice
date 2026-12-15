"use client";

import { Laptop, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { TwoFactorSetup } from "@/components/two-factor-setup";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/form";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { authClient } from "@/lib/auth-client";
import { describeDevice, formatDateTime, timeAgo } from "@/lib/utils";

interface SessionRow {
  id: string;
  token: string;
  createdAt: string | Date;
  expiresAt: string | Date;
  ipAddress?: string | null;
  userAgent?: string | null;
  lastActiveAt?: string | Date | null;
}

export default function ProfilePage() {
  const { me } = useSession();
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data } = await authClient.listSessions();
    setSessions(((data ?? []) as SessionRow[]).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)));
  }, []);
  useEffect(() => void load(), [load]);

  async function endSession(token: string) {
    const { error } = await authClient.revokeSession({ token });
    setNotice(error ? { tone: "error", text: error.message ?? "That session couldn't be ended." } : { tone: "success", text: "Session ended. That device is signed out." });
    void load();
  }

  async function endOthers() {
    const { error } = await authClient.revokeOtherSessions();
    setNotice(error ? { tone: "error", text: error.message ?? "Sessions couldn't be ended." } : { tone: "success", text: "Signed out on every other device." });
    void load();
  }

  async function logoutEverywhere() {
    await authClient.revokeSessions();
    window.location.assign("/login?reason=signed-out");
  }

  const others = sessions?.filter((s) => s.id !== me.session.id).length ?? 0;

  return (
    <div className="mx-auto max-w-[900px] space-y-6">
      <div>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em]">{me.user.name}</h1>
        <p className="mt-1 text-muted">{me.user.email}, {me.user.roleLabel}</p>
      </div>

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      <Panel>
        <PanelHeader
          title="Where you're signed in"
          description={`Sessions end after ${me.session.idleTimeoutMinutes} minutes without activity, or 12 hours after sign-in.`}
          action={others > 0 ? <Button variant="secondary" size="sm" onClick={endOthers}>Sign out other devices</Button> : undefined}
        />
        <ul>
          {sessions === null && <li className="px-5 py-4 text-sm text-muted">Loading sessions…</li>}
          {sessions?.map((s) => {
            const current = s.id === me.session.id;
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-4 border-t border-line-soft px-5 py-4 first:border-t-0">
                <Laptop className="size-5 text-faint" aria-hidden />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-semibold">
                    {describeDevice(s.userAgent)} {current && <Badge tone="good" className="ml-1.5">This device</Badge>}
                  </p>
                  <p className="text-note text-muted">
                    {s.ipAddress ?? "Unknown IP"}, signed in {formatDateTime(s.createdAt)}
                    {s.lastActiveAt ? `, active ${timeAgo(s.lastActiveAt)}` : ""}
                  </p>
                </div>
                {current ? (
                  <Button variant="secondary" size="sm" onClick={() => void authClient.signOut().then(() => window.location.assign("/login?reason=signed-out"))}>Log out</Button>
                ) : (
                  <Button variant="secondary" size="sm" onClick={() => void endSession(s.token)}>End session</Button>
                )}
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft bg-canvas/60 px-5 py-4">
          <p className="text-sm text-ink-soft">Lost a device, or think someone else knows your password?</p>
          <Button variant="danger" size="sm" onClick={logoutEverywhere}>Log out everywhere</Button>
        </div>
      </Panel>

      <SignInMethod />

      <ChangePassword />
    </div>
  );
}

const METHOD_TEXT = {
  email: (me: ReturnType<typeof useSession>["me"]) =>
    `You sign in with your password and a code we email to ${me.user.email}. Keep that inbox secure: anyone who can read it and knows your password can sign in as you.`,
  sms: (me: ReturnType<typeof useSession>["me"]) =>
    `You sign in with your password and a code we text to ${me.user.phoneHint ?? "your phone"}. If you change your number, update it here first.`,
  totp: () =>
    "You sign in with your password and a code from your authenticator app. If you lose your phone, use one of your backup codes and ask the owner to reset your account.",
} as const;

const METHOD_NAME = { email: "Email code", sms: "Text message (SMS)", totp: "Authenticator app" } as const;

function SignInMethod() {
  const { me, refresh } = useSession();
  const [changing, setChanging] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const method = me.user.twoFactorEnabled ? me.user.twoFactorMethod : null;

  return (
    <Panel>
      <PanelHeader
        title="Two-step sign-in"
        description="The second step after your password. Changing it asks for your password and a code from the new method."
        action={!changing && method ? <Button variant="secondary" size="sm" onClick={() => { setDone(null); setChanging(true); }}>Change method</Button> : undefined}
      />
      {changing ? (
        <div className="px-5 py-5">
          <TwoFactorSetup
            onCancel={() => setChanging(false)}
            onDone={(m) => {
              setChanging(false);
              setDone(`Done. You now sign in with ${METHOD_NAME[m].toLowerCase()}. We emailed you a note about the change.`);
              void refresh();
            }}
          />
        </div>
      ) : (
        <div className="space-y-3 px-5 py-4 text-sm">
          {done && <Alert tone="success">{done}</Alert>}
          <div className="flex items-start gap-4">
            <ShieldCheck className={`size-5 shrink-0 ${method ? "text-primary" : "text-warning"}`} aria-hidden />
            <div>
              <p className="font-semibold">{method ? METHOD_NAME[method] : "Not set up"}</p>
              <p className="mt-0.5 text-ink-soft">
                {method ? METHOD_TEXT[method](me) : "You'll be asked to set it up before you can use the back office."}
              </p>
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true });
    setBusy(false);
    if (error) {
      setResult({ tone: "error", text: error.code === "INVALID_PASSWORD" ? "Your current password isn't right." : (error.message ?? "The password couldn't be changed.") });
      return;
    }
    setCurrent("");
    setNext("");
    setResult({ tone: "success", text: "Password changed. Other devices were signed out." });
  }

  return (
    <Panel>
      <PanelHeader title="Change password" description="Changing it signs you out on your other devices." />
      <form onSubmit={submit} className="grid gap-4 px-5 py-5 sm:grid-cols-2" noValidate>
        {result && <Alert tone={result.tone} className="sm:col-span-2">{result.text}</Alert>}
        <Field label="Current password" htmlFor="current-password">
          <Input id="current-password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field label="New password" htmlFor="new-password" hint="At least 10 characters.">
          <Input id="new-password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" loading={busy} disabled={!current || next.length < 10}>Change password</Button>
        </div>
      </form>
    </Panel>
  );
}
