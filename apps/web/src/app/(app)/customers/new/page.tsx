import type { Metadata } from "next";
import { NewCustomer } from "../new-customer";

export const metadata: Metadata = { title: "New customer" };

export default function NewCustomerPage() {
  return <NewCustomer />;
}
