import type { Metadata } from "next";
import { NewAffiliate } from "../new-affiliate";

export const metadata: Metadata = { title: "New affiliate" };

export default function NewAffiliatePage() {
  return <NewAffiliate />;
}
