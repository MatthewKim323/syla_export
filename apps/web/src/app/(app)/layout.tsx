import { redirect } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { getAccount, getRailTree } from "@/lib/queries";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const account = await getAccount();
  if (!account) redirect("/login");
  // Signed in but not admitted. Authentication is not entitlement, and every
  // account that reaches the product can spend money on embeddings and storage.
  if (account.accessStatus !== "approved") redirect("/pending");

  const terms = await getRailTree();

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <Sidebar email={account.email} tier={account.tier} terms={terms} />
      <main className="relative flex-1 overflow-y-auto">{children}</main>
    </div>
  );
}
