"use client";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { Affiliate } from "@/lib/affiliates";
import { useAffiliateForm } from "./affiliate-form";

/** Edits an affiliate beside their page. */
export function AffiliateDialog({ affiliate, onSaved, onClose }: { affiliate: Affiliate; onSaved: (affiliate: Affiliate) => void; onClose: () => void }) {
  const { fields, dirty, busy, close } = useAffiliateForm({ affiliate, onSaved, onClose });

  return (
    <Dialog
      side
      title="Edit affiliate"
      onClose={close}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancel</Button>
          <Button type="submit" form="affiliate-form" loading={busy} disabled={!dirty}>Save changes</Button>
        </>
      }
    >
      {fields}
    </Dialog>
  );
}
