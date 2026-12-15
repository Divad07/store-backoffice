import type { Metadata } from "next";
import { BannerEditor } from "../../banner-editor";

export const metadata: Metadata = { title: "New banner" };

export default function NewBannerEditorPage() {
  return <BannerEditor id={null} />;
}
