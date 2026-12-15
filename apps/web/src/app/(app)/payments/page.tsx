import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Payments" };

export default function PaymentsPage() {
  return <ModulePlaceholder moduleKey="orders" href="/payments" />;
}
