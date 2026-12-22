import type { Metadata } from "next";
import { Suspense } from "react";
import { NewReturn } from "../new-return";

export const metadata: Metadata = { title: "New return" };

export default function NewReturnPage() {
  return (
    <Suspense>
      <NewReturn />
    </Suspense>
  );
}
