import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Promotions" };

export default function PromotionsPage() {
  return <ModulePlaceholder moduleKey="marketing" href="/marketing/promotions" />;
}
