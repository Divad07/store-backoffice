import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Companies" };

export default function CompaniesPage() {
  return <ModulePlaceholder moduleKey="customers" href="/customers/companies" />;
}
