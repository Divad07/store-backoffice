import type { Metadata } from "next";
import { Suspense } from "react";
import { SalesChannels } from "./sales-channels";

export const metadata: Metadata = { title: "Sales channels" };

export default function SalesChannelsPage() {
  return (
    <Suspense>
      <SalesChannels />
    </Suspense>
  );
}
