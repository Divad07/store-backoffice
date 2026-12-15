import type { Metadata } from "next";
import { CustomerProfile } from "../customer-profile";

export const metadata: Metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CustomerProfile key={id} customerId={id} />;
}
