import type { Metadata } from "next";
import { PageEditor } from "../../page-editor";

export const metadata: Metadata = { title: "Page" };

export default async function PageEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PageEditor key={id} id={id} />;
}
