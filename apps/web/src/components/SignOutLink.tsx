"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * Used on /pending, where signing out is the only action available.
 *
 * Sign-out is a network call and then a redirect. Rendering a fixed label for
 * that whole window makes the button look broken and invites a second click,
 * which fires a second signOut against an already-cleared session.
 */
export function SignOutLink() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <button
      onClick={async () => {
        setBusy(true);
        await createClient().auth.signOut();
        router.push("/login");
        router.refresh();
      }}
      disabled={busy}
      className="text-[13px] font-medium text-ink-soft transition hover:text-ink disabled:text-ink-faint"
    >
      {busy ? "Signing out..." : "Sign out"}
    </button>
  );
}
