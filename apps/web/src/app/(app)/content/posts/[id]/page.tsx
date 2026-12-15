import type { Metadata } from "next";
import { PostEditor } from "../../post-editor";

export const metadata: Metadata = { title: "Blog post" };

export default async function PostEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PostEditor key={id} id={id} />;
}
