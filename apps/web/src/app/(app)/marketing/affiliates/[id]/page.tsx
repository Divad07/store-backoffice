import type { Metadata } from "next";
import { AffiliateView } from "../affiliate-view";

export const metadata: Metadata = { title: "Affiliate" };

export default async function AffiliatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AffiliateView key={id} id={id} />;
}
