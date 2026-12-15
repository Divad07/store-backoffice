import type { Metadata } from "next";
import { Suspense } from "react";
import { ProductList } from "./product-list";

export const metadata: Metadata = { title: "Catalog" };

export default function CatalogPage() {
  return (
    <Suspense>
      <ProductList />
    </Suspense>
  );
}
