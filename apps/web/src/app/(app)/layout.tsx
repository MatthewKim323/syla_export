import { redirect } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { Palette } from "@/components/Palette";
import { getAccount, getAppShell, getSessionAdmission } from "@/lib/queries";
import { isOperator } from "@/lib/ops";
import { subscriptionPlanForInterval } from "@syla/core";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const account = await getAccount();
  if (!account) {
    /*
     * Null has two meanings and they deserve different doors. No session at
     * all belongs at /login. A session whose account RLS hides from itself —
     * pending or denied, by design since 0031 — belongs at /pending, where
     * their standing is explained. Sending both to /login put every
     * waitlisted signup in a loop: sign in, bounce to a signed-out screen,
     * sign in again, wondering what broke.
     */
    const admission = await getSessionAdmission();
    redirect(admission ? "/pending" : "/login");
  }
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
