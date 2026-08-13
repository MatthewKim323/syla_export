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
      />

      {/* `tier` as well as `subscription`, because the two answer different
          questions and this page needs both. Branching on the subscription
          alone sent every account that holds Pro without a Stripe record to the
          checkout form, which asked somebody to buy the thing they already
          have. See the note in ../page.tsx. */}
      <SettingSection title={account.subscription ? "Current subscription" : "Syla Pro"}>
        <Billing subscription={account.subscription} tier={account.tier} />
      </SettingSection>
    </Page>
  );
}
