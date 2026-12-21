import type { Metadata } from "next";
import { Suspense } from "react";
import { DiscountList } from "./discount-list";

export const metadata: Metadata = { title: "Discounts" };

export default function DiscountsPage() {
  return (
    <Suspense>
      <DiscountList />
    </Suspense>
  );
}
