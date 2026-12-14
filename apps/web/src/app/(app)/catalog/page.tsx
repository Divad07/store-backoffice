import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Catalog" };

export default function CatalogPage() {
  return <ModulePlaceholder moduleKey="catalog" />;
}
