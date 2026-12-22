import type { Metadata } from "next";
import { Suspense } from "react";
import { CustomerCohorts } from "./customer-cohorts";

export const metadata: Metadata = { title: "Customer cohorts" };

export default function CustomerCohortsPage() {
  return (
    <Suspense>
      <CustomerCohorts />
    </Suspense>
  );
}
