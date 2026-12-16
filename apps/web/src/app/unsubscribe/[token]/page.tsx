import type { Metadata } from "next";
import { Unsubscribe } from "./unsubscribe";

export const metadata: Metadata = { title: { absolute: "Unsubscribe" }, referrer: "no-referrer" };

/** For customers: the link at the bottom of every campaign. Works without signing in, see src/proxy.ts. */
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="flex min-h-screen flex-col items-center bg-canvas px-4 py-10 sm:justify-center">
      <div className="w-full max-w-[420px] rounded-panel border border-line bg-surface p-6 sm:p-8"><Unsubscribe token={token} /></div>
    </main>
  );
}
