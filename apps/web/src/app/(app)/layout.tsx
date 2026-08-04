import { redirect } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { Palette } from "@/components/Palette";
import { getAccount, getRailTree } from "@/lib/queries";
import { isOperator } from "@/lib/ops";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const account = await getAccount();
  if (!account) redirect("/login");
  // Signed in but not admitted. Authentication is not entitlement, and every
  // account that reaches the product can spend money on embeddings and storage.
  if (account.accessStatus !== "approved") redirect("/pending");

  const [terms, operator] = await Promise.all([getRailTree(), isOperator()]);

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <Sidebar email={account.email} tier={account.tier} terms={terms} operator={operator} />
      {/* Padded at the top on small screens so the first heading clears the
          floating menu button rather than sitting under it. */}
      <main className="relative flex-1 overflow-y-auto max-lg:pt-14">{children}</main>
      {/* Reuses the rail's tree rather than fetching its own. Classes and
          lectures are already on the client, so the palette answers for them
          without touching the network. */}
      <Palette terms={terms} />
    </div>
  );
}
