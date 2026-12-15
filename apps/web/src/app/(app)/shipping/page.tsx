import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Shipping" };

export default function ShippingPage() {
  return <ModulePlaceholder moduleKey="orders" href="/shipping" />;
}
