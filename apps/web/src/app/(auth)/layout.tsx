import { StoreMark } from "@/components/store-mark";

// Read the store name at request time (Settings → Store details), falling back to STORE_NAME.
export const dynamic = "force-dynamic";

async function getStoreName() {
  try {
    const res = await fetch(`${process.env.API_INTERNAL_URL ?? "http://localhost:4000"}/api/store-settings/public`, { cache: "no-store", signal: AbortSignal.timeout(2000) });
    if (res.ok) return ((await res.json()) as { name: string }).name;
  } catch {
    // API not reachable: show the configured name instead.
  }
  return process.env.STORE_NAME ?? "Store";
}

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const storeName = await getStoreName();
  return (
    <main className="flex min-h-screen flex-col items-center bg-canvas px-4 py-10 sm:justify-center">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <StoreMark size={36} />
          <span className="min-w-0 truncate text-xl font-bold tracking-[0.02em]">{storeName}</span>
        </div>
        <div className="card p-6 sm:p-8">{children}</div>
        <p className="mt-5 text-center text-note text-muted">For staff only. Sign-ins are recorded.</p>
      </div>
    </main>
  );
}
