import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Content" };

export default function ContentPage() {
  return <ModulePlaceholder moduleKey="content" />;
}
