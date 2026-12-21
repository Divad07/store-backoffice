"use client";

import { CsvImport } from "@/components/csv-import";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";

export default function ImportCustomersPage() {
  const { me } = useSession();
  if (me.permissions.customers !== "edit") return <ModulePlaceholder moduleKey="customers" />;
  return (
    <CsvImport
      noun="customer"
      path="/customers"
      listHref="/customers"
      createdNote="New customers aren't subscribed to marketing emails. Record on their page that they agreed, and how."
      rules={[
        "One row per customer, with a name and an email address, a phone number or both.",
        "Existing customers are matched by id, then email address, then phone number. To change many at once, export, edit and import the same file.",
        "Nothing is deleted: customers that aren't in the file stay as they are.",
        "Leave out a column to keep those values. An empty cell clears the value.",
        "The address is the default one; others stay. Leave it all empty to keep it. The country is its two-letter code, like PH.",
        <>Put | between several tags: <code>VIP|Wholesale</code></>,
        "Email subscriptions can't be imported, because each customer has to agree first.",
      ]}
    />
  );
}
