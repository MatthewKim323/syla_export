import Link from "next/link";
import Image from "next/image";
import { headers } from "next/headers";
import { AlertTriangle, Laptop, Plug } from "lucide-react";
import {
  getAccount,
  getAssistantConnections,
  getConnectionsView,
  getDevices,
  timeAgo,
  type AssistantConnection,
  type Integration,
} from "@/lib/queries";
import type { Tone } from "@syla/core";
import { Chip, Page, PageHeader, SettingRow, SettingSection } from "@/components/ui";
import { AssistantConnect, AssistantDisconnect } from "@/components/AssistantConnect";
import { ConnectionSwitch } from "@/components/ConnectionSwitch";
import { DisconnectDevice } from "@/components/DisconnectDevice";
import { PillSettings } from "@/components/PillSettings";

export const dynamic = "force-dynamic";

const STATE: Record<Integration["state"], { label: string; tone: Tone }> = {
  connected: { label: "Connected", tone: "good" },
  paused: { label: "Paused", tone: "warn" },
  partial: { label: "Partly set up", tone: "warn" },
  available: { label: "Not connected", tone: "neutral" },
};

const ICON: Record<Integration["key"], string> = {
  canvas: "/integrations/canvas.png",
  chatgpt: "/integrations/chatgpt.png",
};

function IntegrationLabel({ integration }: { integration: Integration }) {
  const state = STATE[integration.state];

  return (
    <span className="flex items-start gap-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-line-soft bg-card">
        <Image
          src={ICON[integration.key]}
          alt=""
          width={20}
          height={20}
          className="h-5 w-5 object-contain"
        />
      </span>
      <span className="min-w-0 pt-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span>{integration.name}</span>
          <Chip tone={state.tone}>{state.label}</Chip>
        </span>
        <span className="mt-0.5 block text-[13px] font-normal leading-relaxed text-ink-soft">
          {integration.blurb}
        </span>
      </span>
    </span>
  );
}

function ConnectAssistant() {
  return (
    <Link
      href="#assistant-connection-url"
      className="inline-flex h-[30px] items-center gap-1.5 rounded-full border border-line bg-card px-3 text-[12.5px] font-medium text-ink transition hover:bg-surface-2"
    >
      <Plug size={12} /> Connect
    </Link>
  );
}

function assistantConnection(
  connections: AssistantConnection[],
  ...needles: string[]
): AssistantConnection | null {
  return (
    connections.find((connection) =>
      needles.some((needle) => connection.name.toLowerCase().includes(needle))
    ) ?? null
  );
}

export default async function ConnectionsPage() {
  const [account, view, devices, assistants, headerList] = await Promise.all([
    getAccount(),
    getConnectionsView(),
    getDevices(),
    getAssistantConnections(),
    headers(),
  ]);

  const host =
    headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "usesyla.app";
  const proto = host.startsWith("localhost") ? "http" : "https";
  const mcpUrl = `${proto}://${host}/api/mcp`;

  const find = (key: Integration["key"]) =>
    view.integrations.find((integration) => integration.key === key)!;
  const canvas = find("canvas");
  const chatgpt = find("chatgpt");
  const chatgptConnection = assistantConnection(assistants, "chatgpt", "openai");

  const pillStatus =
    view.pillEnabled === true
      ? "Running on chatgpt.com."
      : view.pillEnabled === false
        ? "Off. Open the Syla extension to turn it on. Chrome requires that permission from inside the extension."
        : "Open the Syla extension once so it can report whether the pill is on.";

  return (
    <Page measure="read">
      <PageHeader
        eyebrow="Connections"
        title="Connections"
        description="Choose what continuously updates your academic state, then choose where you want to use it."
      />

      <SettingSection
        title="Academic state"
        description="Turning a source off pauses future updates. Everything Syla already learned stays available."
      >
        <SettingRow
          label={<IntegrationLabel integration={canvas} />}
          control={
            devices.length === 0 ? (
              <Link
                href="/connect"
                className="inline-flex h-[30px] items-center gap-1.5 rounded-full bg-accent px-3 text-[12.5px] font-medium text-on-accent transition hover:bg-accent-ink"
              >
                <Plug size={12} /> Connect
              </Link>
            ) : (
              <ConnectionSwitch
                source="canvas"
                initialEnabled={view.canvasEnabled}
                name="Canvas"
              />
            )
          }
        >
          {devices.length > 0 && (
            <details className="group ml-11 border-t border-line-soft pt-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[12.5px] text-ink-faint transition hover:text-ink">
                <span>{canvas.detail}</span>
                <span className="shrink-0 text-accent-ink group-open:hidden">Manage</span>
                <span className="hidden shrink-0 text-accent-ink group-open:inline">Close</span>
              </summary>
              <div className="mt-2 divide-y divide-[var(--color-line-soft)]">
                {devices.map((device) => (
                  <div key={device.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Laptop size={14} className="shrink-0 text-ink-faint" />
                      <span className="truncate text-[13.5px] text-ink">
                        {device.label ?? "Browser"}
                      </span>
                      <span className="shrink-0 text-[12.5px] text-ink-faint">
                        {timeAgo(device.lastSeenAt)}
                      </span>
                    </span>
                    <DisconnectDevice deviceId={device.id} label={device.label ?? "Browser"} />
                  </div>
                ))}
              </div>
            </details>
          )}
        </SettingRow>

      </SettingSection>

      {view.problems.length > 0 && (
        <SettingSection
          title="Needs attention"
          description="These problems can leave ChatGPT with incomplete or stale course context."
        >
          {view.problems.map((problem, index) => (
            <SettingRow
              key={`${problem.courseId ?? "sync"}-${index}`}
              label={
                <span className="flex items-center gap-2">
                  <AlertTriangle size={14} className="text-warn" /> {problem.label}
                </span>
              }
              description={problem.detail}
              control={
                problem.courseId ? (
                  <Link
                    href={`/courses/${problem.courseId}`}
                    className="text-[12.5px] font-medium text-accent-ink hover:text-accent"
                  >
                    Open course
                  </Link>
                ) : null
              }
            />
          ))}
        </SettingSection>
      )}

      <SettingSection
        title="Assistants"
        description={
          account
            ? `Use the same academic state in up to ${account.limits.llmIntegrations} ${account.limits.llmIntegrations === 1 ? "assistant" : "assistants"} on your plan.`
            : undefined
        }
      >
        <SettingRow
          label={<IntegrationLabel integration={chatgpt} />}
          control={
            chatgptConnection ? (
              <AssistantDisconnect connection={chatgptConnection} />
            ) : (
              <ConnectAssistant />
            )
          }
        >
          <div className="ml-11">
            {chatgpt.detail && <p className="text-[12.5px] text-ink-faint">{chatgpt.detail}</p>}
            <details className="group mt-2 border-t border-line-soft pt-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[12.5px] text-ink-faint transition hover:text-ink">
                <span>ChatGPT extension settings</span>
                <span className="shrink-0 text-accent-ink group-open:hidden">Show</span>
                <span className="hidden shrink-0 text-accent-ink group-open:inline">Hide</span>
              </summary>
              <p className="mt-3 text-[13px] leading-relaxed text-ink-soft">{pillStatus}</p>
              <PillSettings initial={view.panel} disabled={!view.pillEnabled} />
            </details>
          </div>
        </SettingRow>

        <SettingRow
          label="Connection URL"
          description="Paste this into ChatGPT as a custom connector. It contains no secret."
        >
          <div id="assistant-connection-url">
            <AssistantConnect mcpUrl={mcpUrl} />
          </div>
        </SettingRow>
      </SettingSection>

    </Page>
  );
}
