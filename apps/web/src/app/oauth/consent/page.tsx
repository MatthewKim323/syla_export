import { redirect } from "next/navigation";
import { Check, ShieldCheck, Sparkles, X } from "lucide-react";
import { getClient, redirectUriAllowed } from "@/lib/oauth";
import { getAccount } from "@/lib/queries";

/**
 * The consent screen.
 *
 * Says what the assistant will actually be able to do, in the terms a student
 * cares about, and what it will not. "Grants read scope" is not consent, it is
 * paperwork. The list below is the real answer to "what am I agreeing to".
 *
 * Re-validates client_id and redirect_uri even though /api/oauth/authorize
 * already did. This page is reachable by typing its URL, and a consent screen
 * that trusts its own query string will happily authorise anybody.
 */
export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const p = await searchParams;
  const one = (k: string) => (Array.isArray(p[k]) ? p[k][0] : p[k]) ?? "";

  const clientId = one("client_id");
  const redirectUri = one("redirect_uri");
  const challenge = one("code_challenge");
  const method = one("code_challenge_method");

  const client = clientId ? await getClient(clientId) : null;
  if (!client || !redirectUriAllowed(redirectUri, client.redirectUris) || method !== "S256" || !challenge) {
    redirect("/oauth/error?description=" + encodeURIComponent("This connection request is not valid."));
  }

  const account = await getAccount();
  if (!account) redirect("/login");

  const appName = client.clientName?.trim() || "An assistant";
  const host = (() => {
    try {
      return new URL(redirectUri).host;
    } catch {
      return redirectUri;
    }
  })();

  return (
    <div className="aurora min-h-dvh">
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-accent text-on-accent">
            <Sparkles size={16} />
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.01em]">Syla</span>
        </div>

        <h1 className="mt-7 text-[26px] font-medium leading-tight tracking-[-0.02em]">
          Connect {appName} to your classes?
        </h1>
        <p className="mt-2 text-[14.5px] leading-relaxed text-ink-soft">
          Signed in as <span className="text-ink">{account.email}</span>. Results will be sent to{" "}
          <span className="font-mono text-[13px] text-ink">{host}</span>.
        </p>

        <div className="card mt-6 p-5">
          <div className="label-mono mb-3">What it will be able to do</div>
          <ul className="space-y-2 text-[13.5px] leading-relaxed text-ink-soft">
            {[
              "Read your course names, assignments, and deadlines",
              "Search the lecture slides and readings Syla has indexed",
              "See announcements from your instructors",
            ].map((t) => (
              <li key={t} className="flex items-start gap-2.5">
                <Check size={14} className="mt-0.5 shrink-0 text-accent" />
                {t}
              </li>
            ))}
          </ul>

          <div className="rule-fade my-4" />

          <div className="label-mono mb-3">What it will never be able to do</div>
          <ul className="space-y-2 text-[13.5px] leading-relaxed text-ink-soft">
            {[
              "Change or submit anything in Canvas",
              "Reach your Canvas password or session",
              "Read anything from a course you have not connected",
            ].map((t) => (
              <li key={t} className="flex items-start gap-2.5">
                <X size={14} className="mt-0.5 shrink-0 text-ink-faint" />
                {t}
              </li>
            ))}
          </ul>
        </div>

        <form action="/api/oauth/authorize" method="POST" className="mt-5">
          {["client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method"].map((k) =>
            one(k) ? <input key={k} type="hidden" name={k} value={one(k)} /> : null
          )}
          <div className="flex gap-2.5">
            <button
              type="submit"
              name="approve"
              value="yes"
              className="flex-1 rounded-full bg-accent px-4 py-2.5 text-[13.5px] font-medium text-on-accent transition hover:bg-accent-ink"
            >
              Connect
            </button>
            <button
              type="submit"
              name="approve"
              value="no"
              className="rounded-full border border-line bg-field px-4 py-2.5 text-[13.5px] font-medium text-ink transition hover:bg-sidebar"
            >
              Cancel
            </button>
          </div>
        </form>

        <div className="mt-5 flex items-start gap-2.5">
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-accent" />
          <p className="text-[12.5px] leading-relaxed text-ink-faint">
            You can disconnect this at any time from Connections, and it stops working immediately.
          </p>
        </div>
      </main>
    </div>
  );
}
