import type { Metadata } from "next";
import { EmailView } from "../email-view";

export const metadata: Metadata = { title: "Email" };

export default async function EmailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EmailView key={id} id={id} />;
}
