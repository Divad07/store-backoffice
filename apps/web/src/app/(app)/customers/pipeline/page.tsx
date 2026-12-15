import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Sales pipeline" };

export default function SalesPipelinePage() {
  return <ModulePlaceholder moduleKey="customers" href="/customers/pipeline" />;
}
