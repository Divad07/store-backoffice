"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import type { Permissions, StaffRole } from "@/lib/permissions";
import { Button } from "./ui/button";

export interface Me {
  user: { id: string; name: string; email: string; role: StaffRole; roleLabel: string; twoFactorEnabled: boolean; twoFactorMethod: "totp" | "email" | "sms" | null; phoneHint: string | null; image?: string | null };
  permissions: Permissions;
  session: { id: string; createdAt: string; expiresAt: string; idleTimeoutMinutes: number };
  requireTwoFactor: boolean;
  storeName: string;
  /** Store currency (ISO 4217), from Settings → Store details. */
  currency: string;
  /** Where orders ship from, if Settings → Store details says so. */
  shipsFrom: string | null;
}

interface SessionContextValue {
  me: Me;
  refresh: () => Promise<void>;
  signOut: (reason?: string) => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <SessionProvider>");
  return ctx;
}

function showOnTop(el: HTMLDivElement | null) {
  el?.showPopover();
}

const ACTIVITY_KEY = "backoffice:last-activity";
const WARN_BEFORE_MS = 2 * 60_000;
const HEARTBEAT_MS = 60_000;

function readSharedActivity(fallback: number) {
  try {
    return Number(localStorage.getItem(ACTIVITY_KEY)) || fallback;
  } catch {
    return fallback;
  }
}

export async function signOutAndLeave(reason = "signed-out") {
  try {
    await authClient.signOut();
  } finally {
    window.location.assign(`/login?reason=${reason}`);
  }
}

/**
 * Loads the signed-in staff member and enforces the idle timeout in the browser:
 * activity in any tab keeps the session alive, a warning shows 2 minutes before
 * sign-out, and the server enforces the same limit independently.
 */
export function SessionProvider({ children, requireTwoFactorDone = true }: { children: React.ReactNode; requireTwoFactorDone?: boolean }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const lastActivity = useRef(Date.now());
  const lastBeat = useRef(Date.now());

  const refresh = useCallback(async () => {
    try {
      const data = await api<Me>("/me");
      if (requireTwoFactorDone && data.requireTwoFactor && !data.user.twoFactorEnabled) {
        window.location.assign("/setup-2fa");
        return;
      }
      setMe(data);
    } catch (err) {
      // 401s redirect inside api(); anything else is shown here.
      setLoadError(err instanceof Error ? err.message : "Couldn't load your account");
    }
  }, [requireTwoFactorDone]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const markActive = useCallback(() => {
    const now = Date.now();
    if (now - lastActivity.current < 5_000) return;
    lastActivity.current = now;
    try {
      localStorage.setItem(ACTIVITY_KEY, String(now));
    } catch {
      /* storage unavailable: this tab tracks itself */
    }
    setSecondsLeft(null);
  }, []);

  useEffect(() => {
    if (!me) return;
    const idleMs = me.session.idleTimeoutMinutes * 60_000;
    const events = ["pointerdown", "keydown", "scroll", "pointermove", "focus"] as const;
    events.forEach((e) => window.addEventListener(e, markActive, { passive: true }));

    const timer = window.setInterval(() => {
      const now = Date.now();
      const last = Math.max(lastActivity.current, readSharedActivity(lastActivity.current));
      lastActivity.current = last;
      const idleFor = now - last;

      if (idleFor >= idleMs) {
        window.clearInterval(timer);
        void signOutAndLeave("idle");
        return;
      }
      setSecondsLeft(idleFor >= idleMs - WARN_BEFORE_MS ? Math.ceil((idleMs - idleFor) / 1000) : null);

      // Tell the server the person is still here, at most once a minute.
      if (last > lastBeat.current && now - lastBeat.current >= HEARTBEAT_MS) {
        lastBeat.current = now;
        void api("/me/heartbeat", { method: "POST" }).catch(() => undefined);
      }
    }, 1_000);

    return () => {
      window.clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, markActive));
    };
  }, [me, markActive]);

  if (loadError) {
    return (
      <div className="grid min-h-screen place-items-center p-6 text-center">
        <div className="max-w-sm space-y-4">
          <p className="font-semibold">The back office couldn&apos;t load.</p>
          <p className="text-sm text-muted">{loadError}</p>
          <Button onClick={() => window.location.reload()}>Try again</Button>
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="grid min-h-screen place-items-center" aria-busy="true">
        <span className="size-6 animate-spin rounded-full border-2 border-line border-t-primary" aria-label="Loading" />
      </div>
    );
  }

  return (
    <SessionContext.Provider value={{ me, refresh, signOut: signOutAndLeave }}>
      {children}
      {secondsLeft !== null && (
        // A popover, so it also shows on top of an open dialog.
        <div
          ref={showOnTop}
          popover="manual"
          role="alertdialog"
          aria-live="assertive"
          aria-label="You're about to be signed out"
          className="fixed inset-x-0 bottom-0 top-auto m-0 w-full max-w-none border-0 bg-transparent p-4"
        >
          <div className="mx-auto flex w-full max-w-lg items-center gap-4 rounded-panel bg-ink px-4 py-3 text-white shadow-overlay">
            <div className="flex-1 text-sm">
              <p className="font-medium">Still there?</p>
              <p className="text-white/70">
                You&apos;ll be signed out in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")} to keep the store safe.
              </p>
            </div>
            <Button variant="inverse" size="sm" onClick={() => { lastActivity.current = 0; markActive(); lastBeat.current = 0; }}>
              Stay signed in
            </Button>
          </div>
        </div>
      )}
    </SessionContext.Provider>
  );
}
