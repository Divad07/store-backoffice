import type { Metadata } from "next";
import { CustomerEditor } from "../customer-editor";

export const metadata: Metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CustomerEditor key={id} customerId={id} />;
}
