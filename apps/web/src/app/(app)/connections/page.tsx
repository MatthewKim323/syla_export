import Link from "next/link";
import { headers } from "next/headers";
import { Check, Laptop, Plug, ShieldCheck } from "lucide-react";
import {
  getAccount,
  getConnectionsView,
  getDevices,
  getAssistantConnections,
  getStudyProfile,
  timeAgo,
  type Integration,
} from "@/lib/queries";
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
 * This page used to be organised by machinery: Plan, Browsers, Assistants,
 * Memory. That is how the system is built and not how anyone looks for things.
 * Someone asking "can ChatGPT see my classes" should find a row called
 * ChatGPT, rather than having to infer it from a browser list and a list of
 * OAuth grants.
 *
 * Unbuilt integrations are listed too. A student seeing Gmail marked as not
 * built yet learns the shape of the product; hiding it means the only way to
 * know is to ask.
 */

const STATE_CHIP: Record<Integration["state"], { label: string; className: string }> = {
  connected: { label: "Connected", className: "bg-accent-soft text-accent-ink" },
  // Its own state, not a rounding of connected or disconnected: the connector
  // works and the pill does not, and those are two different things a student
  // may have wanted.
  partial: { label: "Partly set up", className: "bg-amber-100 text-amber-900" },
  available: { label: "Not connected", className: "bg-surface-2 text-ink-faint" },
  planned: { label: "Not built yet", className: "bg-surface-2 text-ink-faint" },
};

function Row({
  integration,
  children,
}: {
  integration: Integration;
  children?: React.ReactNode;
}) {
  const chip = STATE_CHIP[integration.state];
  const dim = integration.state === "planned";

  return (
    <div className={`card p-5 ${dim ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <h3 className="text-[15.5px] font-semibold text-ink">{integration.name}</h3>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${chip.className}`}>
          {chip.label}
        </span>
      </div>
      <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-soft">{integration.blurb}</p>
      {integration.detail && (
        <p className="mt-1 text-[12.5px] text-ink-faint">{integration.detail}</p>
      )}
      {children}
    </div>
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

  return (
    <div className="mx-auto max-w-4xl px-8 py-12">
      <div className="label-mono mb-3">Connections</div>
      <h1 className="text-[40px] font-medium leading-tight tracking-[-0.02em] text-ink">
        What can reach your classes
      </h1>
      <p className="mt-2 text-[15px] text-ink-soft">
        Syla only sends the specific course context an assistant asks for, on the request it asks
        for it.
      </p>

      <div className="label-mono mb-3 mt-9">Where your classes come from</div>
      <Row integration={canvas}>
        {devices.length === 0 ? (
          <Link
            href="/connect"
            className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-on-accent transition hover:bg-accent-ink"
          >
            <Plug size={13} /> Set up the extension
          </Link>
        ) : (
          <div className="mt-4 divide-y divide-[var(--color-line-soft)] border-t border-line-soft">
            {devices.map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Laptop size={14} className="shrink-0 text-ink-faint" />
                  <span className="truncate text-[13.5px] text-ink">{d.label ?? "Browser"}</span>
                  <span className="shrink-0 text-[12.5px] text-ink-faint">
                    {timeAgo(d.lastSeenAt)}
                  </span>
                </div>
                <DisconnectDevice deviceId={d.id} label={d.label ?? "Browser"} />
              </div>
            ))}
          </div>
        )}
      </Row>

      <div className="label-mono mb-3 mt-9">Assistants</div>
      <div className="grid gap-3">
        <Row integration={chatgpt}>
          <div className="mt-4 grid gap-2.5 border-t border-line-soft pt-4">
            <div className="flex items-start gap-2.5">
              {view.pillEnabled ? (
                <Check size={14} className="mt-0.5 shrink-0 text-accent" />
              ) : (
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-ink-faint" />
              )}
              <p className="text-[13px] leading-relaxed text-ink-soft">
                <span className="font-medium text-ink">The pill on ChatGPT</span>
                {view.pillEnabled === true && " is running."}
                {view.pillEnabled === false &&
                  " is off. Chrome only lets an extension ask for permission to run on a site from inside the extension itself, so open the Syla icon in your toolbar and turn it on there."}
                {/* Never reported is not the same as off, and saying "off" here
                    would be a confident claim about something we have not been
                    told. */}
                {view.pillEnabled === null &&
                  " has not reported in. Open the Syla icon in your toolbar once and it will say whether it is on."}
              </p>
            </div>
          </div>
          <PillSettings initial={view.panel} disabled={!view.pillEnabled} />
        </Row>

        <Row integration={find("claude")} />
      </div>

      <div className="mt-4">
        <AssistantConnect mcpUrl={mcpUrl} connections={assistants} />
        <p className="mt-2 px-1 text-[12.5px] text-ink-faint">
          {account &&
            `Your plan allows ${account.limits.llmIntegrations} connected ${account.limits.llmIntegrations === 1 ? "assistant" : "assistants"}.`}
        </p>
      </div>

      <div className="label-mono mb-3 mt-9">Coming</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Row integration={find("gmail")} />
        <Row integration={find("drive")} />
      </div>

      <div className="label-mono mb-3 mt-9">Plan</div>
      {account && <Billing tier={account.tier} status={account.subscriptionStatus} />}

      {/* Sits with the other controls rather than on the dashboard, because the
          thing a student most needs from it is the ability to read and erase
          it, and that is what this page is for. */}
      {account?.limits.learningMemory && (
        <>
          <div className="label-mono mb-3 mt-9">What Syla has noticed</div>
          <StudyMemory profile={studyProfile} />
        </>
      )}

      <div className="mt-9 flex items-start gap-3 rounded-2xl border border-line bg-sidebar px-5 py-4">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-accent" />
        <p className="text-[13px] leading-relaxed text-ink-soft">
          Syla never has your Canvas password. You can disconnect a browser or an assistant at any
          time, and deleting a course removes everything derived from it.
        </p>
      </div>

      {/* Last on the page, and unstyled until opened. Every control the privacy
          policy promises now exists somewhere a student can actually reach. */}
      <div className="label-mono mb-3 mt-9">Danger zone</div>
      {account && <DeleteAccount email={account.email} />}
    </div>
  );
}
