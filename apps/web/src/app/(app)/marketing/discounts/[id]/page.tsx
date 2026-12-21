import type { Metadata } from "next";
import { EditDiscount } from "../discount-form";

export const metadata: Metadata = { title: "Discount" };

export default async function DiscountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditDiscount key={id} id={id} />;
}
