"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/safe-next";

/**
 * Implicit-flow landing.
 *
 * PKCE sign-ins resolve entirely in /auth/callback on the server. Some links
 * (notably admin-generated ones) come back on the implicit flow instead, with
 * the tokens in the URL fragment. Fragments are never sent to a server, so the
 * exchange has to happen here in the browser. setSession writes the same
 * cookies the SSR client reads, so the rest of the app cannot tell the
 * difference.
 */
export default function AuthCompletePage() {
  return (
    <Suspense>
      <Complete />
    </Suspense>
  );
}

function Complete() {
  // Sanitized before it ever reaches location.replace: raw, this was an open
  // redirect that a sign-in link could aim at any site.
  const next = safeNextPath(useSearchParams().get("next")) ?? "/home";
  const [error, setError] = useState<string | null>(null);
  // React runs effects twice in development. Without this guard the second pass
  // finds a fragment the first pass already consumed and reports a false error.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const params = new URLSearchParams(location.hash.slice(1));
    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");

    if (!accessToken || !refreshToken) {
      const message =
        params.get("error_description") ?? "This sign-in link is missing its tokens.";
      queueMicrotask(() => setError(message));
      return;
    }

    createClient()
      .auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
      .then(({ error }) => {
        if (error) {
          setError(error.message);
          return;
        }
        // A full navigation, not a client transition: the session cookies were
        // just written and every downstream page is server-rendered against
        // them, so the request has to start fresh. It also drops the fragment
        // from history rather than leaving tokens in the back button.
        location.replace(next);
      });
  }, [next]);

  return (
    <div className="grid min-h-dvh place-items-center px-6">
      {error ? (
        <div className="glass-strong w-full max-w-sm rounded-2xl p-6">
          <p className="text-[14px] leading-relaxed text-ink-soft">{error}</p>
          <a
            href="/login"
            className="mt-4 inline-block text-[13px] font-medium text-accent-ink hover:text-accent"
          >
            Back to sign in
          </a>
        </div>
      ) : (
        <Loader2 size={22} className="animate-spin text-ink-faint" />
      )}
    </div>
  );
}
