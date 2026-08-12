import { Suspense } from "react";
import { signupsOpen } from "@/lib/signups";
import { LoginForm } from "./LoginForm";

/**
 * Sign in.
 *
 * A server component purely so it can read whether signups are open before
 * anything renders. That flag decides one sentence at the bottom of the screen,
 * and it has to be right on the first paint: a stranger who arrives from a
 * video, reads "Invite-only right now", and leaves is not going to wait for a
 * client fetch to correct it.
 *
 * The form itself is a client component in ./LoginForm.tsx, because it holds
 * form state and calls Supabase from the browser.
 */
export default async function LoginPage() {
  const open = await signupsOpen();

  return (
    <Suspense>
      <LoginForm open={open} />
    </Suspense>
  );
}
