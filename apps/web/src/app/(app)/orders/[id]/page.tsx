import type { Metadata } from "next";
import { OrderDetail } from "../order-detail";

export const metadata: Metadata = { title: "Order" };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderDetail key={id} orderId={id} />;
}
