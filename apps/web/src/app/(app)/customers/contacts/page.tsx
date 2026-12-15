import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/module-placeholder";

export const metadata: Metadata = { title: "Contacts" };

export default function ContactsPage() {
  return <ModulePlaceholder moduleKey="customers" href="/customers/contacts" />;
}
