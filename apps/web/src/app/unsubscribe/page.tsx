import Link from "next/link";
import { Sparkles } from "lucide-react";
import { ResumeAlerts } from "./ResumeAlerts";

export const metadata = {
  title: "Email preferences — Syla",
  description: "Sync alerts turned off.",
};

/**
 * What a student sees after clicking "stop these emails".
 *
 * Public, and it has to be: the person reading this has just told us to leave
 * them alone, and answering that with a sign-in form would be both rude and
 * unconvincing. The work already happened in the route that redirected here.
 *
 * The undo matters more than it looks. This link sits at the bottom of a message
 * about something being broken, directly under a link to the Health page, which
 * is a good way to be clicked by accident. Recovering from that should not
 * require remembering which account it was.
 */

const COPY: Record<string, { title: string; body: string }> = {
  off: {
    title: "Done. No more sync alerts.",
    body: "Syla will not email you when a class stops syncing. Everything else about your account is unchanged, and you can still see sync status any time on the Health page.",
  },
  invalid: {
    title: "That link has expired",
    body: "It may have already been used, or the account it belonged to was deleted. You can change email preferences from Settings while signed in.",
  },
  error: {
    title: "Something went wrong",
    body: "The preference could not be saved. Try the link again, or change it from Settings while signed in.",
  },
};

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string; token?: string }>;
}) {
  const { state, token } = await searchParams;
  const copy = COPY[state ?? ""] ?? COPY.invalid!;

  return (
    <div className="min-h-dvh">
      <main className="mx-auto max-w-lg px-6 pb-24 pt-16">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-accent text-on-accent">
            <Sparkles size={16} />
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.01em]">Syla</span>
        </Link>

        <h1 className="mt-10 text-[26px] font-medium leading-tight tracking-[-0.02em]">
          {copy.title}
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-soft">{copy.body}</p>

        {state === "off" && token && (
          <div className="mt-6">
            <ResumeAlerts token={token} />
          </div>
        )}

        <p className="mt-8 text-[13.5px] text-ink-faint">
          <Link href="/settings" className="text-accent-ink hover:text-accent">
            Open settings
          </Link>
        </p>
      </main>
    </div>
  );
}
