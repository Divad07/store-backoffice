import { KeyRound, ShieldCheck, Timer } from "lucide-react";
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
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-ink px-12 py-12 text-white lg:flex">
        <ShelfPattern />
        <div className="relative flex items-center gap-3">
          <StoreMark />
          <span className="text-[15px] font-semibold tracking-tight">{storeName}</span>
        </div>
        <div className="relative max-w-sm">
          <p className="text-[34px] font-semibold leading-[1.12] tracking-[-0.02em]">
            The back room of your store.
          </p>
          <p className="mt-4 text-[15px] leading-relaxed text-white/65">
            Orders, products, customers and pages, for the people who run the shop. Staff only.
          </p>
        </div>
        <ul className="relative space-y-3 text-[13px] text-white/60">
          <li className="flex items-center gap-2.5"><ShieldCheck className="size-4 text-white/45" aria-hidden />Two-step sign-in with an authenticator app</li>
          <li className="flex items-center gap-2.5"><Timer className="size-4 text-white/45" aria-hidden />Signed out after 30 minutes without activity</li>
          <li className="flex items-center gap-2.5"><KeyRound className="size-4 text-white/45" aria-hidden />Every sign-in is recorded in the audit log</li>
        </ul>
      </aside>
      <main className="flex items-center justify-center bg-surface px-6 py-12 sm:px-10">
        <div className="w-full max-w-[380px]">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <StoreMark />
            <span className="text-[15px] font-semibold">{storeName}</span>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

/** Quiet shelving lines in the background of the sign-in panel. */
function ShelfPattern() {
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.07]" aria-hidden>
      <defs>
        <pattern id="shelves" width="160" height="96" patternUnits="userSpaceOnUse">
          <path d="M0 95.5h160" stroke="white" />
          <rect x="14" y="40" width="22" height="55" fill="none" stroke="white" />
          <rect x="42" y="58" width="30" height="37" fill="none" stroke="white" />
          <rect x="80" y="30" width="16" height="65" fill="none" stroke="white" />
          <rect x="102" y="64" width="40" height="31" fill="none" stroke="white" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#shelves)" />
    </svg>
  );
}
