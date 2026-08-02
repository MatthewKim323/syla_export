import Link from "next/link";
import { AlertTriangle } from "lucide-react";

/**
 * Where a connection request lands when it cannot be trusted.
 *
 * Deliberately a dead end. The reason this page exists rather than redirecting
 * back to the app is that the failures which reach it are exactly the ones
 * where the redirect target is the untrusted part.
 */
export default async function OAuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ description?: string }>;
}) {
  const { description } = await searchParams;

  return (
    <div className="aurora min-h-dvh">
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12">
        <span className="grid h-10 w-10 place-items-center rounded-2xl bg-amber-100 text-amber-900">
          <AlertTriangle size={19} />
        </span>
        <h1 className="mt-5 text-[24px] font-medium leading-tight tracking-[-0.02em]">
          Syla did not connect that app
        </h1>
        <p className="mt-2 text-[14.5px] leading-relaxed text-ink-soft">
          {description ?? "The connection request was not valid."}
        </p>
        <p className="mt-3 text-[13px] leading-relaxed text-ink-faint">
          Nothing was shared. If you started this from ChatGPT or Claude, try connecting again from
          there; if it keeps failing, the app may be misconfigured.
        </p>
        <Link
          href="/connections"
          className="mt-6 inline-block w-fit rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-white transition hover:bg-accent-ink"
        >
          Back to Connections
        </Link>
      </main>
    </div>
  );
}
