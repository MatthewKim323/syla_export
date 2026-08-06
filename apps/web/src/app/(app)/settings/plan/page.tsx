import { redirect } from "next/navigation";
import { Billing } from "@/components/Billing";
import { Page, PageHeader, SettingSection } from "@/components/ui";
import { getAccount } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function PlanPage() {
  const account = await getAccount();
  if (!account) redirect("/login");

  return (
    <Page measure="read">
      <PageHeader
        eyebrow="Settings"
        title="Plan"
        description="Choose your billing cadence or manage your current Syla Pro subscription."
      />

      <SettingSection title={account.subscription ? "Current subscription" : "Syla Pro"}>
        <Billing subscription={account.subscription} />
      </SettingSection>
    </Page>
  );
}
