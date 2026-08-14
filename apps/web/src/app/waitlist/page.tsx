import { redirect } from "next/navigation";
import { signupsOpen } from "@/lib/signups";
import { WaitlistForm } from "./WaitlistForm";

export const dynamic = "force-dynamic";

/**
 * The room you wait in, but only while there is actually a wait.
 *
 * While signups are open, asking somebody to "request access" is a promise to
 * email them about a door they could have walked through, so this page steps
 * aside. The form itself lives in ./WaitlistForm.tsx and comes straight back
 * the moment the door closes.
 */
export default async function WaitlistPage() {
  if (await signupsOpen()) redirect("/login");
  return <WaitlistForm />;
}
