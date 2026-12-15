import type { Metadata } from "next";
import { BannerEditor } from "../../banner-editor";

export const metadata: Metadata = { title: "Banner" };

export default async function BannerEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BannerEditor key={id} id={id} />;
}
