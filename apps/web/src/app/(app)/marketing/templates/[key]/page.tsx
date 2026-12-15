import type { Metadata } from "next";
import { TemplateEditor } from "../template-editor";

export const metadata: Metadata = { title: "Email template" };

export default async function TemplatePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return <TemplateEditor key={key} templateKey={key} />;
}
