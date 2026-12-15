import type { Metadata } from "next";
import { Suspense } from "react";
import { EmailList } from "./email-list";

export const metadata: Metadata = { title: "Email log" };

export default function EmailsPage() {
  return (
    <Suspense>
      <EmailList />
    </Suspense>
  );
}
