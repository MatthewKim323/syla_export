import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { report } from "@/lib/observe";

/**
 * Whether anybody may create a working account right now.
 *
 * The switch itself lives in `service_settings`, a single row, because the
 * moment it is wanted is the moment nobody wants to wait for a deploy: a bot
 * flood at 2am, or a cost spike halfway through a launch. One UPDATE takes
 * effect on the next signup.
 *
 *   -- close the door
 *   update service_settings set signups_open = false, updated_at = now();
 *
 * The database is the enforcement, not this function. `enforce_user_allowlist`
 * reads the same row on every insert into `users`, so an application bug cannot
 * let somebody in and this function cannot keep somebody out. What it is for is
 * telling the sign-in screen which sentence to print, which is a different job
 * with much lower stakes.
 *
 * Fails closed. If the setting cannot be read, the screen says invite-only,
 * which is the safe thing to be wrong about: the worst case is one confused
 * visitor rather than an open door nobody meant to open.
 */
export async function signupsOpen(): Promise<boolean> {
  try {
    const { data, error } = await createAdminClient().rpc("signups_are_open");
    if (error) throw new Error(error.message);
    return data === true;
  } catch (e) {
    report(e, { code: "signups_state_unavailable" }, "warning");
    return false;
  }
}

/**
 * The one call to action a stranger should see, given the state of the door.
 *
 * Computed in one place because it appears in five: the nav, the hero, the
 * pricing band, the closing band, and the footer. When the door opened, four
 * of those kept sending every visitor to the waitlist to "request access" to
 * a product they could have signed into on the spot, which is a funnel that
 * ends in an email nobody is going to send.
 */
export interface SignupCta {
  href: "/login" | "/waitlist";
  label: string;
}

export async function signupCta(): Promise<SignupCta> {
  return (await signupsOpen())
    ? { href: "/login", label: "Get started" }
    : { href: "/waitlist", label: "Request access" };
}
