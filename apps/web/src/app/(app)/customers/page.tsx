import type { Metadata } from "next";
import { Suspense } from "react";
import { CustomerList } from "./customer-list";

export const metadata: Metadata = { title: "Customers" };

export default function CustomersPage() {
  return (
    <Suspense>
      <CustomerList />
    </Suspense>
  );
}
