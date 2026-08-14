import { redirect } from "next/navigation";
import { Clock, Sparkles } from "lucide-react";
import { getSessionAdmission } from "@/lib/queries";
import { SignOutLink } from "@/components/SignOutLink";

export const dynamic = "force-dynamic";

/**
 * Signed in, not yet admitted.
 *
 * Says plainly that the account exists and is waiting, rather than pretending
 * sign-in failed. Someone who was told they were invited and then hits a
 * generic error assumes the product is broken.
 */
export default async function PendingPage() {
  /*
   * Read through the admission path, not getAccount(): RLS deliberately hides
   * a pending account from itself (0031), so the account read returns null
   * for exactly the audience this page exists for. That null used to bounce
   * them to /login, which made this whole page unreachable by anyone who
   * needed it.
   */
  const admission = await getSessionAdmission();
  if (!admission) redirect("/login");
  if (admission.status === "approved") redirect("/home");

  const denied = admission.status === "denied";

  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="w-full max-w-sm">
        <div className="mb-7 flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-accent text-on-accent">
            <Sparkles size={16} />
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.01em]">Syla</span>
        </div>

        <div className="glass-strong rounded-2xl p-6">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-accent-soft text-accent-ink">
            <Clock size={17} />
          </div>
          <h1 className="mt-3.5 text-[20px] font-medium tracking-[-0.01em]">
            {denied ? "Not available on this account" : "You are on the list"}
          </h1>
          <p className="mt-1.5 text-[14px] leading-relaxed text-ink-soft">
            {denied ? (
              <>
                Syla is not open for <span className="text-ink">{admission.email}</span> right now.
              </>
            ) : (
              <>
                <span className="text-ink">{admission.email}</span> is signed in, but Syla is in a
                small private beta while we get retrieval right on real courses. We will email you
                the moment a spot opens.
              </>
            )}
          </p>

          <div className="rule-fade my-5" />
          <SignOutLink />
        </div>

        <p className="mt-4 px-1 text-[12.5px] leading-relaxed text-ink-faint">
          Invited on a different email? Sign out and use that one.
        </p>
      </div>
    </div>
  );
}
