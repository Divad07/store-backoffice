"use client";

import { useEffect } from "react";
import { SessionProvider, signOutAndLeave, useSession } from "@/components/session-provider";
import { StoreMark } from "@/components/store-mark";
import { TwoFactorSetup } from "@/components/two-factor-setup";
import { Button } from "@/components/ui/button";

export default function SetupTwoFactorPage() {
  return (
    <SessionProvider requireTwoFactorDone={false}>
      <div className="min-h-screen bg-canvas">
        <header className="flex h-16 items-center gap-3 border-b border-line bg-surface px-6">
          <StoreMark />
          <span className="text-[15px] font-semibold">Set up two-step sign-in</span>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => void signOutAndLeave()}>Log out</Button>
        </header>
        <main className="mx-auto max-w-[760px] px-6 py-10">
          <Setup />
        </main>
      </div>
    </SessionProvider>
  );
}

function Setup() {
  const { me } = useSession();

  useEffect(() => {
    if (me.user.twoFactorEnabled) window.location.replace("/");
  }, [me.user.twoFactorEnabled]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Every staff account needs this before using the back office. You can change it later from your profile.</p>
      <TwoFactorSetup onDone={() => window.location.assign("/")} />
    </div>
  );
}
