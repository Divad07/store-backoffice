import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Support" };

export default function SupportPage() {
  return <ModulePlaceholder moduleKey="support" />;
}
