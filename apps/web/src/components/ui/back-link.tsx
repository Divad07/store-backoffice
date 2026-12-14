import { ArrowLeft } from "lucide-react";
import Link from "next/link";

/** "Back to …" link shown above the title of a sub-page. */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="-ml-2 inline-flex items-center gap-1.5 rounded-[var(--radius-control)] px-2 py-1 text-sm font-medium text-ink-soft hover:bg-line-soft hover:text-ink"
    >
      <ArrowLeft className="size-4" aria-hidden />
      {children}
    </Link>
  );
}
