import { redirect } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { Palette } from "@/components/Palette";
import { getAccount, getAppShell } from "@/lib/queries";
import { isOperator } from "@/lib/ops";
import { subscriptionPlanForInterval } from "@syla/core";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const account = await getAccount();
  if (!account) redirect("/login");
  // Signed in but not admitted. Authentication is not entitlement, and every
  // account that reaches the product can spend money on embeddings and storage.
  if (account.accessStatus !== "approved") redirect("/pending");

  const [shell, operator] = await Promise.all([getAppShell(account), isOperator()]);
  const billingPlan = subscriptionPlanForInterval(
    account.subscription?.intervalMonths ?? null
  );

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <Sidebar
        email={account.email}
        tier={account.tier}
        shell={shell}
        operator={operator}
        planLabel={
          account.tier !== "free" && account.subscription && billingPlan
            ? `Pro · ${billingPlan.label}`
            : null
        }
      />
      {/* Padded at the top on small screens so the first heading clears the
          floating menu button rather than sitting under it. */}
      <main className="relative flex-1 overflow-y-auto max-lg:pt-14">{children}</main>
      <Palette shell={shell} />
    </div>
  );
}
