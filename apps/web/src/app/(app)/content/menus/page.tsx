import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Navigation menus" };

export default function NavigationMenusPage() {
  return <ModulePlaceholder moduleKey="content" href="/content/menus" />;
}
