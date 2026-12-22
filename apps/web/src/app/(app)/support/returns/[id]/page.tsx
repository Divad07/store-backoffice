import type { Metadata } from "next";
import { ReturnDetail } from "../return-detail";

export const metadata: Metadata = { title: "Return" };

export default async function ReturnPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReturnDetail key={id} returnId={id} />;
}
