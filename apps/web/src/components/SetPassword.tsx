"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui";

/**
 * Set or replace the account password.
 *
 * Sign-in was Google or an emailed link, which covers a student on their own
 * laptop and nobody else. A link cannot be delivered to someone who does not
 * hold the inbox, and that is not an edge case: it is every reviewer of every
 * marketplace Syla submits to, who must be handed working credentials rather
 * than an address to receive mail at.
 *
 * `updateUser` both sets a first password and replaces an existing one, so
 * there is no state to detect and no second code path. It acts on the caller's
 * own session, which is why this needs no API route: the session is the
 * authorisation, and adding a server endpoint would only widen the surface.
 *
 * There is deliberately no forgotten-password flow. The magic link already is
 * one, it is on the sign-in screen, and it works whether or not a password was
 * ever set. A reset email would be a second, weaker copy of a path that exists.
 */
export function SetPassword() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  /*
   * Above Supabase's own six-character floor. A password here protects
   * coursework and, through the connected assistant, everything Syla can read,
   * so the weakest thing the backend would accept is not the right bar.
   */
  const MIN = 10;

  async function save() {
    if (password.length < MIN) {
      setError(`Use at least ${MIN} characters.`);
      return;
    }

    setBusy(true);
    setError(null);

    const { error: failure } = await createClient().auth.updateUser({ password });

    setBusy(false);

    if (failure) {
      setError(failure.message);
      return;
    }

    // Clear it rather than leaving it sitting in a field on a settings page
    // somebody walks away from.
    setPassword("");
    setOpen(false);
    setDone(true);
  }

  if (!open) {
    return (
      <span className="inline-flex items-center gap-3">
        {/* `good` is not a colour in this system. tone.ts maps it to
            accent-ink, which is the lifted navy that stays legible as text. */}
        {done && <span className="text-[13px] text-accent-ink">Saved</span>}
        <Button
          size="sm"
          onClick={() => {
            setOpen(true);
            setDone(false);
          }}
        >
          {done ? "Change again" : "Set password"}
        </Button>
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-end gap-2.5">
      <label className="block">
        <span className="sr-only">New password</span>
        <input
          type="password"
          autoFocus
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder={`At least ${MIN} characters`}
          autoComplete="new-password"
          className="mt-1 h-9 w-[15rem] rounded-md border border-line bg-field px-3 text-[13px] text-ink outline-none transition placeholder:text-ink-faint focus:border-accent"
        />
      </label>
      <Button size="sm" variant="primary" onClick={save} disabled={busy}>
        {busy && <Loader2 size={12} className="animate-spin" />}
        {busy ? "Saving" : "Save"}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setOpen(false);
          setPassword("");
          setError(null);
        }}
      >
        Cancel
      </Button>
      {error && <span className="w-full text-[12px] text-bad">{error}</span>}
    </div>
  );
}
