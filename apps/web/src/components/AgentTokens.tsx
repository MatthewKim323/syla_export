"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2, Plus, Terminal } from "lucide-react";
import { SCOPES, SCOPE_LABELS, type Scope } from "@syla/core";
import { Button } from "@/components/ui";

/**
 * Tokens a student's own agent holds.
 *
 * The whole surface is built around one uncomfortable fact: the value is shown
 * exactly once and is genuinely unrecoverable. Every decision here follows from
 * that. The new token gets its own panel rather than a row in the list, the
 * copy button is the most prominent thing on screen, and dismissing it takes a
 * deliberate click on something that says the value is about to disappear.
 *
 * Scopes default to the two an agent almost always wants and never to
 * everything, because a default of "all" is how a student ends up handing a
 * script from a forum every document they have ever synced.
 */

export interface AgentToken {
  id: string;
  name: string;
  scopes: Scope[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  expired: boolean;
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export function AgentTokens({ tokens, canCreate }: { tokens: AgentToken[]; canCreate: boolean }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<Scope[]>(["academic:read", "changes:read"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ token: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);

  async function create() {
    if (!name.trim()) return setError("Give it a name you will recognise later.");
    if (!scopes.length) return setError("Choose at least one thing it may read.");

    setBusy(true);
    setError(null);
    const res = await fetch("/api/agents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), scopes }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);

    if (!res.ok) {
      setError(
        body.error === "requires_pro"
          ? "Agent access is part of Syla Pro."
          : body.error === "too_many"
            ? "You already have ten active tokens. Revoke one first."
            : "Could not create that token."
      );
      return;
    }

    setFresh({ token: body.token, name: body.name });
    setCreating(false);
    setName("");
    router.refresh();
  }

  async function revoke(id: string) {
    setBusy(true);
    await fetch(`/api/agents?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setBusy(false);
    router.refresh();
  }

  return (
    <div>
      {/* The one-time reveal. Deliberately the loudest thing on the page while
          it is here, because a student who navigates away without copying has
          lost the value permanently and we cannot help them. */}
      {fresh && (
        <div className="mb-4 rounded-xl border border-accent bg-accent-soft p-4">
          <div className="text-[13.5px] font-medium text-ink">
            {fresh.name} is ready. Copy it now.
          </div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">
            This is the only time it will ever be shown. Syla stores only a hash, so if you lose
            it you will need to create another.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-line bg-card px-3 py-2 text-[12px] text-ink">
              {fresh.token}
            </code>
            <Button
              size="sm"
              variant="primary"
              onClick={async () => {
                await navigator.clipboard.writeText(fresh.token);
                setCopied(true);
              }}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <button
            onClick={() => {
              setFresh(null);
              setCopied(false);
            }}
            className="mt-3 text-[12.5px] text-ink-faint transition hover:text-ink"
          >
            I have saved it, hide this
          </button>
        </div>
      )}

      {tokens.length > 0 && (
        <div className="mb-3 divide-y divide-[var(--color-line-soft)]">
          {tokens.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[14px] text-ink">
                  <Terminal size={14} className="shrink-0 text-ink-faint" />
                  <span className="truncate">{t.name}</span>
                </div>
                <div className="mt-0.5 text-[12.5px] text-ink-faint">
                  {t.scopes.map((s) => SCOPE_LABELS[s]?.title ?? s).join(" · ")}
                </div>
                <div className="mt-0.5 text-[12px] text-ink-quiet">
                  {t.lastUsedAt ? `Last used ${shortDate(t.lastUsedAt)}` : "Never used"}
                  {" · "}
                  {t.expired ? (
                    <span className="text-bad">Expired</span>
                  ) : (
                    `Expires ${shortDate(t.expiresAt)}`
                  )}
                </div>
              </div>
              <Button size="sm" variant="danger" onClick={() => revoke(t.id)} disabled={busy}>
                Revoke
              </Button>
            </div>
          ))}
        </div>
      )}

      {creating ? (
        <div className="rounded-xl border border-line bg-card p-4">
          <label className="block">
            <span className="text-[12.5px] font-medium text-ink-soft">What is it for?</span>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My study agent"
              className="mt-1 h-9 w-full rounded-md border border-line bg-field px-3 text-[13px] text-ink outline-none focus:border-accent"
            />
          </label>

          <div className="mt-3">
            <span className="text-[12.5px] font-medium text-ink-soft">What may it read?</span>
            <div className="mt-1.5 space-y-1.5">
              {SCOPES.map((scope) => (
                <label key={scope} className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={scopes.includes(scope)}
                    onChange={(e) =>
                      setScopes((prev) =>
                        e.target.checked ? [...prev, scope] : prev.filter((s) => s !== scope)
                      )
                    }
                    className="mt-0.5 accent-[var(--color-accent)]"
                  />
                  <span className="min-w-0">
                    <span className="block text-[13px] text-ink">{SCOPE_LABELS[scope].title}</span>
                    <span className="block text-[12px] leading-relaxed text-ink-faint">
                      {SCOPE_LABELS[scope].detail}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <Button size="sm" variant="primary" onClick={create} disabled={busy}>
              {busy && <Loader2 size={12} className="animate-spin" />}
              {busy ? "Creating" : "Create token"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setCreating(false)} disabled={busy}>
              Cancel
            </Button>
            {error && <span className="text-[12.5px] text-bad">{error}</span>}
          </div>
        </div>
      ) : (
        <Button size="sm" onClick={() => setCreating(true)} disabled={!canCreate}>
          <Plus size={13} />
          New agent token
        </Button>
      )}

      {!canCreate && (
        <p className="mt-2 text-[12.5px] leading-relaxed text-ink-quiet">
          Agent tokens are part of Syla Pro.{" "}
          <Link href="/settings/plan" className="text-accent-ink transition hover:text-accent">
            Upgrade
          </Link>
        </p>
      )}
    </div>
  );
}
