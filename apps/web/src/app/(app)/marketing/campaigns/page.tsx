import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Campaigns" };

export default function CampaignsPage() {
  return <ModulePlaceholder moduleKey="marketing" href="/marketing/campaigns" />;
}
