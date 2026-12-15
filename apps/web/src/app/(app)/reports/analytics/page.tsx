import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Business analytics" };

export default function BusinessAnalyticsPage() {
  return <ModulePlaceholder moduleKey="reports" href="/reports/analytics" />;
}
