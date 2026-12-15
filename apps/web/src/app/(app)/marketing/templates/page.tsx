import type { Metadata } from "next";
import { TemplateList } from "./template-list";

export const metadata: Metadata = { title: "Email templates" };

export default function TemplatesPage() {
  return <TemplateList />;
}
