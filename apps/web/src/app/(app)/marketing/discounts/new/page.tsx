import type { Metadata } from "next";
import { NewDiscount } from "../discount-form";

export const metadata: Metadata = { title: "New discount" };

export default function NewDiscountPage() {
  return <NewDiscount />;
}
