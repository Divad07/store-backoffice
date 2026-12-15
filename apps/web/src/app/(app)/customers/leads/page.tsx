import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Leads" };

export default function LeadsPage() {
  return <ModulePlaceholder moduleKey="customers" href="/customers/leads" />;
}
