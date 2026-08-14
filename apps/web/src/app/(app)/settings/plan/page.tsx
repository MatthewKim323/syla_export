import { redirect } from "next/navigation";
import { Billing } from "@/components/Billing";
import { ActivatingSubscription } from "@/components/ActivatingSubscription";
import { Page, PageHeader, SettingSection } from "@/components/ui";
import { getAccount } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>;
}) {
  const [account, { checkout }] = await Promise.all([getAccount(), searchParams]);
  if (!account) redirect("/login");

  /*
   * Back from Stripe, before the webhook. Checkout redirects here with
   * ?checkout=complete, and entitlement only moves when the webhook lands a
   * few seconds later. Until it does, the account still reads as free, and
   * rendering the buy form to somebody who just paid reads as the charge not
   * working. The activating state polls until the database agrees.
   */
  const paid = account.tier !== "free" || account.subscription !== null;
  const activating = checkout === "complete" && !paid;

  return (
    <Page measure="read">
      <PageHeader
        eyebrow="Settings"
        title="Plan"
      />

      {checkout === "canceled" && !paid && (
        <p className="mb-6 border-y border-line py-3 text-[13px] text-ink-soft">
          Checkout was canceled. You have not been charged.
        </p>
      )}

      {/* `tier` as well as `subscription`, because the two answer different
          questions and this page needs both. Branching on the subscription
          alone sent every account that holds Pro without a Stripe record to the
          checkout form, which asked somebody to buy the thing they already
          have. See the note in ../page.tsx. */}
      {/* Three states, three titles: a subscription to manage, a plan held
          without one (comped), or the pitch. The comped case used to repeat
          "Syla Pro" as both section title and row title, which read as a
          rendering bug on the page where trust matters most. */}
      <SettingSection
        title={
          account.subscription
            ? "Current subscription"
            : account.tier !== "free"
              ? "Current plan"
              : "Syla Pro"
        }
      >
        {activating ? (
          <ActivatingSubscription />
        ) : (
          <Billing subscription={account.subscription} tier={account.tier} />
        )}
      </SettingSection>
    </Page>
  );
}
