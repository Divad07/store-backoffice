import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Inventory" };

export default function InventoryPage() {
  return <ModulePlaceholder moduleKey="catalog" href="/catalog/inventory" />;
}
