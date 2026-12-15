import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md px-6 py-32 text-center">
      <h1 className="text-section">This page doesn&apos;t exist</h1>
      <p className="mt-1.5 text-sm text-muted">Check the address, or start again from the dashboard.</p>
      <Button asChild variant="secondary" className="mt-5"><Link href="/">Go to the dashboard</Link></Button>
    </main>
  );
}
