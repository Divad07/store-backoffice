import type { Metadata } from "next";
import { PageEditor } from "../../page-editor";

export const metadata: Metadata = { title: "New page" };

export default function NewPageEditorPage() {
  return <PageEditor id={null} />;
}
