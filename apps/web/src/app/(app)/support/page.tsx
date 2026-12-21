import type { Metadata } from "next";
import { Suspense } from "react";
import { TicketList } from "./ticket-list";

export const metadata: Metadata = { title: "Support" };

export default function SupportPage() {
  return (
    <Suspense>
      <TicketList />
    </Suspense>
  );
}
