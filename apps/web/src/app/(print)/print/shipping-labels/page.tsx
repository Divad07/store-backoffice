import type { Metadata } from "next";
import { Suspense } from "react";
import { ShippingLabels } from "./shipping-labels";

export const metadata: Metadata = { title: "Shipping labels" };

export default function ShippingLabelsPage() {
  return (
    <Suspense>
      <ShippingLabels />
    </Suspense>
  );
}
