import type { Metadata } from "next";
import { MarketingOverview } from "./marketing-overview";

export const metadata: Metadata = { title: "Marketing" };

export default function MarketingPage() {
  return <MarketingOverview />;
}
