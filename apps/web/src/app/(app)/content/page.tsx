import type { Metadata } from "next";
import { ContentOverview } from "./content-overview";

export const metadata: Metadata = { title: "Content" };

export default function ContentPage() {
  return <ContentOverview />;
}
