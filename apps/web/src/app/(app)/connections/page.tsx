import Link from "next/link";
import Image from "next/image";
import { headers } from "next/headers";
import { AlertTriangle, Laptop, Plug } from "lucide-react";
import {
  getAssistantConnections,
  getConnectionsView,
  getDevices,
  timeAgo,
  type AssistantConnection,
  type Integration,
} from "@/lib/queries";
import type { Tone } from "@syla/core";
import { Chip, Page, PageHeader, SettingRow, SettingSection } from "@/components/ui";
import { limitsFor, type Tier } from "@syla/core";
import { AgentTokens } from "@/components/AgentTokens";
import { listAgentTokens } from "@/lib/agent-tokens";
import { getAccount } from "@/lib/queries";
import { AssistantDisconnect } from "@/components/AssistantDisconnect";
import { ConnectorSetup } from "@/components/ConnectorSetup";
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
  const [view, devices, assistants, headerList, account] = await Promise.all([
    getConnectionsView(),
    getDevices(),
    getAssistantConnections(),
    headers(),
    getAccount(),
  ]);

  // Agent tokens are a Pro capability, and the same rule the API enforces:
  // a tier that can only hold one assistant connection is not one that gets to
  // mint credentials for arbitrary scripts.
  const canCreateAgents = limitsFor((account?.tier ?? "free") as Tier).llmIntegrations > 1;
  const tokens = account ? await listAgentTokens(account.id) : [];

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
    view.pillEnabled === true ? "On" : view.pillEnabled === false ? "Off" : "Open extension";

  return (
    <Page measure="read">
      <PageHeader title="Connections" />

      <SettingSection title="Academic state">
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
        <SettingSection title="Needs attention">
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

      <SettingSection title="Assistants">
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
                <span>ChatGPT pill</span>
                <span className="shrink-0 text-accent-ink group-open:hidden">{pillStatus}</span>
                <span className="hidden shrink-0 text-accent-ink group-open:inline">Hide</span>
              </summary>
              <PillSettings initial={view.panel} disabled={!view.pillEnabled} />
            </details>
          </div>
        </SettingRow>

        {/*
          * Every other assistant.
          *
          * ChatGPT keeps the row above because it has a one-click path and it is
          * what most students already have open. This row is the reason anybody
          * using Claude, Cursor, or anything else finds out Syla works for them:
          * the endpoint always served them, and naming only ChatGPT was enough
          * to imply it did not.
          */}
        <SettingRow
          label="Connect a different assistant"
          description="One URL, any client that speaks MCP. There is no secret in it and no key to paste."
        >
          <div id="assistant-connection-url">
            <ConnectorSetup mcpUrl={mcpUrl} />
          </div>
        </SettingRow>
      </SettingSection>

      {/*
        * Agents.
        *
        * Deliberately last and deliberately plain. Most students will never open
        * this, and it must not compete with the two things everybody needs,
        * which are Canvas and ChatGPT. For the students who do build something,
        * everything they need is here: a token, its scopes, and a link to the
        * documentation that shows the first request.
        */}
      <SettingSection
        title="Your own agents"
        description="Give a script or an AI agent read access to your coursework. It can see your classes, deadlines, and material, and it can never submit anything or change your account."
      >
        <SettingRow label="Agent tokens">
          <AgentTokens tokens={tokens} canCreate={canCreateAgents} />
        </SettingRow>

        <SettingRow
          label="Endpoint"
          description="Speak MCP over HTTP, with the token as a bearer credential."
          control={
            <a
              href="/docs/agents"
              className="text-[13px] text-accent-ink transition hover:text-accent"
            >
              Read the docs
            </a>
          }
        >
          <code className="block overflow-x-auto rounded-lg border border-line bg-surface-2 px-3 py-2 text-[12px] text-ink">
            {mcpUrl}
          </code>
        </SettingRow>
      </SettingSection>

    </Page>
  );
}
