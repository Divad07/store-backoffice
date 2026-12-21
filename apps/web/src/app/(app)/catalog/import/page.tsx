"use client";

import { CsvImport } from "@/components/csv-import";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";

export default function ImportPage() {
  const { me } = useSession();
  if (me.permissions.catalog !== "edit") return <ModulePlaceholder moduleKey="catalog" />;
  return (
    <CsvImport
      noun="product"
      path="/catalog"
      listHref="/catalog"
      createdNote="New products are drafts unless the file says live. Images can't be imported: add them on each product."
      rules={[
        "One row per variant. Rows with the same slug are one product.",
        "Existing products are matched by slug and variants by SKU. To change many at once, export, edit and import the same file.",
        "Nothing is deleted: products and variants that aren't in the file stay as they are.",
        "Leave out a column to keep those values. An empty cell clears the value.",
        <>Categories and collections use their web address, with | between several: <code>tees|new-in</code></>,
      ]}
    />
  );
}
