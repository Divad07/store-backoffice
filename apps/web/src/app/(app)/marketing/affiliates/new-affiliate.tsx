"use client";

import { useRouter } from "next/navigation";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/feedback";
import { PageHeader, PageMessage } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { canView } from "@/lib/permissions";
import { useAffiliateForm } from "./affiliate-form";

const LIST = "/marketing/affiliates";

export function NewAffiliate() {
  const { me } = useSession();
  if (!canView(me.permissions, "marketing")) return <ModulePlaceholder moduleKey="marketing" />;
  if (me.permissions.marketing !== "edit") return <PageMessage title="You can't add affiliates" href={LIST} link="Back to affiliates">Your role can look at marketing but not change it. Ask the store owner if you need to.</PageMessage>;
  return <AffiliatePageForm />;
}

function AffiliatePageForm() {
  const router = useRouter();
  const toast = useToast();
  const { fields, dirty, busy, close } = useAffiliateForm({
    // Replaced, so going back leads to the list and not to an empty form.
    onSaved: (a) => { toast("Affiliate added."); router.replace(`${LIST}/${a.id}`); },
    onClose: () => router.push(LIST),
  });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="New affiliate" description="A partner who recommends your store and earns commission with their own code." />
      <Panel>
        <PanelHeader title="Details" />
        <div className="p-4 pt-3">{fields}</div>
      </Panel>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" form="affiliate-form" loading={busy} disabled={!dirty}>Add affiliate</Button>
      </div>
    </div>
  );
}
