import type { Metadata } from "next";
import { PostEditor } from "../../post-editor";

export const metadata: Metadata = { title: "New post" };

export default function NewPostEditorPage() {
  return <PostEditor id={null} />;
}
