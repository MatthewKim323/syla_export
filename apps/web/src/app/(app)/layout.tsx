import { redirect } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { getAccount } from "@/lib/queries";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const account = await getAccount();
  if (!account) redirect("/login");

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <Sidebar email={account.email} tier={account.tier} />
      <main className="relative flex-1 overflow-y-auto">{children}</main>
    </div>
  );
}
