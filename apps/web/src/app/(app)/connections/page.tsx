import Link from "next/link";
import { headers } from "next/headers";
import { Laptop, Plug } from "lucide-react";
import {
  getAccount,
  getConnectionsView,
  getDevices,
  getAssistantConnections,
  getStudyProfile,
  timeAgo,
  type Integration,
} from "@/lib/queries";
import type { Tone } from "@syla/core";
import { Chip, SettingRow, SettingSection } from "@/components/ui";
import { StudyMemory } from "@/components/StudyMemory";
import { DisconnectDevice } from "@/components/DisconnectDevice";
import { DeleteAccount } from "@/components/DeleteAccount";
import { Billing } from "@/components/Billing";
import { AssistantConnect } from "@/components/AssistantConnect";
import { PillSettings } from "@/components/PillSettings";

export const dynamic = "force-dynamic";

/**
 * Everything that can reach a student's classes, in one place.
 *
 * Organised by integration rather than by subsystem: someone asking "can
 * ChatGPT see my classes" should find a row called ChatGPT, not have to infer
 * it from a browser list and a list of OAuth grants.
 *
 * Nothing here is a card. The first version boxed every integration in a
 * bordered, rounded container, which is what docs/SURFACE.md §3.1 exists to
 * stop: the box carries no information and five stacked read as a filing
 * cabinet. Heading, hairline, rows.
 */

const STATE: Record<Integration["state"], { label: string; tone: Tone }> = {
  connected: { label: "Connected", tone: "good" },
  // Its own state rather than a rounding of the other two: the connector works
  // and the pill does not, and a student may have wanted either.
  partial: { label: "Partly set up", tone: "warn" },
  available: { label: "Not connected", tone: "neutral" },
  planned: { label: "Not built yet", tone: "neutral" },
};

function Name({ integration }: { integration: Integration }) {
  const s = STATE[integration.state];
  return (
    <span className="flex items-center gap-2">
      {integration.name}
      <Chip tone={s.tone}>{s.label}</Chip>
    </span>
  );
}

export default async function ConnectionsPage() {
  const [account, view, devices, assistants, studyProfile, headerList] = await Promise.all([
    getAccount(),
    getConnectionsView(),
    getDevices(),
    getAssistantConnections(),
    getStudyProfile(),
    headers(),
  ]);

  // Built from the request so a preview deployment hands out its own URL rather
  // than pointing every student's assistant at production.
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "syla-nine.vercel.app";
  const proto = host.startsWith("localhost") ? "http" : "https";
  const mcpUrl = `${proto}://${host}/api/mcp`;

  const find = (key: Integration["key"]) => view.integrations.find((i) => i.key === key)!;
  const canvas = find("canvas");
  const chatgpt = find("chatgpt");

  const pillStatus =
    view.pillEnabled === true
      ? "Running on chatgpt.com."
      : view.pillEnabled === false
        ? "Off. Chrome only lets an extension ask for permission to run on a site from inside the extension, so open the Syla icon in your toolbar and turn it on there."
        : // Never reported is not the same as off, and saying "off" would be a
          // confident claim about something nobody has told us.
          "Has not reported in. Open the Syla icon in your toolbar once and it will say whether it is on.";

  return (
    <div className="mx-auto max-w-3xl px-8 py-12">
      <h1 className="text-[32px] font-semibold leading-tight tracking-[-0.02em] text-ink">
        Connections
      </h1>
      <p className="mt-1.5 text-[14.5px] leading-relaxed text-ink-soft">
        Syla only sends the specific course context an assistant asks for, on the request it asks
        for it.
      </p>

      <div className="mt-10">
        <SettingSection title="Where your classes come from">
          <SettingRow
            label={<Name integration={canvas} />}
            description={canvas.blurb}
            control={
              devices.length === 0 ? (
                <Link
                  href="/connect"
                  className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-[13px] font-medium text-on-accent transition hover:bg-accent-ink"
                >
                  <Plug size={13} /> Set up
                </Link>
              ) : (
                <span className="text-[13px] text-ink-soft">{canvas.detail}</span>
              )
            }
          >
            {devices.length > 0 && (
              <div className="divide-y divide-[var(--color-line-soft)]">
                {devices.map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Laptop size={14} className="shrink-0 text-ink-faint" />
                      <span className="truncate text-[13.5px] text-ink">
                        {d.label ?? "Browser"}
                      </span>
                      <span className="shrink-0 text-[12.5px] text-ink-faint">
                        {timeAgo(d.lastSeenAt)}
                      </span>
                    </span>
                    <DisconnectDevice deviceId={d.id} label={d.label ?? "Browser"} />
                  </div>
                ))}
              </div>
            )}
          </SettingRow>
        </SettingSection>

        <SettingSection
          title="Assistants"
          description={
            account
              ? `Your plan allows ${account.limits.llmIntegrations} connected ${account.limits.llmIntegrations === 1 ? "assistant" : "assistants"}.`
              : undefined
          }
        >
          <SettingRow
            label={<Name integration={chatgpt} />}
            description={chatgpt.blurb}
            control={
              chatgpt.detail ? (
                <span className="text-[13px] text-ink-soft">{chatgpt.detail}</span>
              ) : undefined
            }
          >
            <p className="text-[13px] leading-relaxed text-ink-soft">
              <span className="font-medium text-ink">The pill on ChatGPT.</span> {pillStatus}
            </p>
            <PillSettings initial={view.panel} disabled={!view.pillEnabled} />
          </SettingRow>

          <SettingRow
            label={<Name integration={find("claude")} />}
            description={find("claude").blurb}
            control={
              find("claude").detail ? (
                <span className="text-[13px] text-ink-soft">{find("claude").detail}</span>
              ) : undefined
            }
          />

          <SettingRow
            label="Connection URL"
            description="Paste this into ChatGPT or Claude to connect. It carries no secret, so it is safe to share a screenshot of."
          >
            <AssistantConnect mcpUrl={mcpUrl} connections={assistants} />
          </SettingRow>
        </SettingSection>

        <SettingSection
          title="Coming"
          description="Not built yet, and listed so you can see where this is going."
        >
          {(["gmail", "drive"] as const).map((key) => (
            <SettingRow
              key={key}
              label={<Name integration={find(key)} />}
              description={find(key).blurb}
            />
          ))}
        </SettingSection>

        <SettingSection title="Plan">
          {account && (
            <SettingRow label="Current plan">
              <Billing tier={account.tier} status={account.subscriptionStatus} />
            </SettingRow>
          )}
        </SettingSection>

        {/* Sits with the other controls rather than on the dashboard, because
            what a student most needs from it is the ability to read and erase
            it, and that is what this page is for. */}
        {account?.limits.learningMemory && (
          <SettingSection
            title="What Syla has noticed"
            description="Patterns Syla has picked up from what you ask about. Yours to read and to erase."
          >
            <SettingRow label="Study memory">
              <StudyMemory profile={studyProfile} />
            </SettingRow>
          </SettingSection>
        )}

        <SettingSection
          title="Danger zone"
          description="Syla never has your Canvas password. Disconnecting a browser or an assistant is instant, and deleting a course removes everything derived from it."
        >
          {account && (
            <SettingRow
              label="Delete your account"
              description="Removes every course, note, and connection, and cannot be undone."
            >
              <DeleteAccount email={account.email} />
            </SettingRow>
          )}
        </SettingSection>
      </div>
    </div>
  );
}
