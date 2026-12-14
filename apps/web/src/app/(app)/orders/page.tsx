import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Orders" };

export default function OrdersPage() {
  return <ModulePlaceholder moduleKey="orders" />;
}
