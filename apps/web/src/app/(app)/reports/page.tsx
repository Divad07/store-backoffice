import type { Metadata } from "next";
import { Suspense } from "react";
import { SalesReport } from "./sales-report";

export const metadata: Metadata = { title: "Sales reports" };

export default function SalesReportsPage() {
  return (
    <Suspense>
      <SalesReport />
    </Suspense>
  );
}
