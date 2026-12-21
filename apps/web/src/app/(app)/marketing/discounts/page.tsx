import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Discounts" };

export default function DiscountsPage() {
  return <ModulePlaceholder moduleKey="marketing" href="/marketing/discounts" />;
}
