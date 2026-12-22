import type { Metadata } from "next";
import { CannedReplies } from "./canned-replies";

export const metadata: Metadata = { title: "Canned replies" };

export default function CannedRepliesPage() {
  return <CannedReplies />;
}
