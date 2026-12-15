import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderForm } from "../order-form";

export const metadata: Metadata = { title: "New order" };

export default function NewOrderPage() {
  return (
    <Suspense>
      <OrderForm />
    </Suspense>
  );
}
