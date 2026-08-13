"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { ASSISTANT_CLIENTS, type ClientKey } from "@syla/core";

/**
 * One URL, and what to do with it in whichever assistant the student uses.
 *
 * The row this replaces showed the endpoint and a copy button, under the label
 * "Custom connector URL". Everything needed to connect Claude was already
 * working behind that string, and no student would ever have guessed it: the
 * page named exactly one assistant, so the reasonable conclusion was that
 * exactly one assistant was supported.
 *
 * The tabs are the fix. They cost nothing to render and they answer the
 * question the old row silently raised, which is "does this work with mine".
 *
 * Deliberately not a link out to documentation. A student who has just copied a
 * URL is four clicks from done, and sending them to a docs site to find out
 * which four loses more people than it helps.
 */
export function ConnectorSetup({ mcpUrl }: { mcpUrl: string }) {
  const [active, setActive] = useState<ClientKey>(ASSISTANT_CLIENTS[0].key);
  const [copied, setCopied] = useState(false);

  const client = ASSISTANT_CLIENTS.find((c) => c.key === active) ?? ASSISTANT_CLIENTS[0];

  async function copy() {
    await navigator.clipboard.writeText(mcpUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md border border-line bg-sidebar px-3 py-2 font-mono text-[12.5px] text-ink">
          {mcpUrl}
        </code>
        <button
          onClick={copy}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[13px] font-medium text-on-accent transition hover:bg-accent-ink"
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>

      <div
        role="tablist"
        aria-label="Choose your assistant"
        className="mt-3 flex flex-wrap gap-1"
      >
        {ASSISTANT_CLIENTS.map((option) => {
          const selected = option.key === active;
          return (
            <button
              key={option.key}
              role="tab"
              type="button"
              aria-selected={selected}
              onClick={() => setActive(option.key)}
              className={`rounded-full px-3 py-1 text-[12.5px] font-medium transition ${
                selected
                  ? "bg-accent-soft text-accent-ink"
                  : "text-ink-faint hover:bg-surface-2 hover:text-ink"
              }`}
            >
              {option.name}
            </button>
          );
        })}
      </div>

      <div className="mt-2.5 rounded-lg border border-line-soft bg-surface-2 px-3.5 py-3">
        <p className="text-[12.5px] text-ink-faint">{client.note}</p>

        <ol className="mt-2 space-y-1.5">
          {client.steps.map((step, index) => (
            <li key={index} className="flex gap-2.5 text-[12.5px] leading-relaxed text-ink-soft">
              {/* Numbered because these are strictly ordered: the approval
                  screen cannot appear before the URL is pasted. */}
              <span className="shrink-0 font-mono text-[11px] text-ink-quiet">{index + 1}</span>
              <span className="min-w-0">{step}</span>
            </li>
          ))}
        </ol>

        {client.requires && (
          <p className="mt-2.5 border-t border-line-soft pt-2.5 text-[12px] leading-relaxed text-ink-quiet">
            {client.requires}
          </p>
        )}
      </div>
    </div>
  );
}
