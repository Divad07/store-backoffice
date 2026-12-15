import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Website settings" };

export default function WebsiteSettingsPage() {
  return <ModulePlaceholder moduleKey="content" href="/content/website" />;
}
