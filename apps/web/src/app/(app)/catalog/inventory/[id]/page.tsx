import type { Metadata } from "next";
import { StockEditor } from "../stock-editor";

export const metadata: Metadata = { title: "Inventory" };

export default async function StockPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ list?: string | string[] }> }) {
  const [{ id }, { list }] = await Promise.all([params, searchParams]);
  return <StockEditor key={id} variantId={id} list={typeof list === "string" ? list : ""} />;
}
