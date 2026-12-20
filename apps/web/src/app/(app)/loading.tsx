import { Skeleton } from "@/components/ui/page";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-9" />
      <Skeleton className="h-64" />
    </div>
  );
}
