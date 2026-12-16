import type { Metadata } from "next";
import { GoogleAnalytics } from "./google-analytics";

export const metadata: Metadata = { title: "Google Analytics" };

export default function GoogleAnalyticsPage() {
  return <GoogleAnalytics />;
}
