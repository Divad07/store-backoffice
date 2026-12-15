import type { Metadata } from "next";
import { CustomerEditor } from "../customer-editor";

export const metadata: Metadata = { title: "New customer" };

export default function NewCustomerPage() {
  return <CustomerEditor customerId={null} />;
}
