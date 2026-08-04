import Link from "next/link";
import { Laptop, Plug, ShieldCheck } from "lucide-react";
import { getAccount, getAssistantConnections, getDevices, getStudyProfile, timeAgo } from "@/lib/queries";
import { StudyMemory } from "@/components/StudyMemory";
import { DisconnectDevice } from "@/components/DisconnectDevice";
import { DeleteAccount } from "@/components/DeleteAccount";
import { Billing } from "@/components/Billing";
import { AssistantConnect } from "@/components/AssistantConnect";
import { headers } from "next/headers";

export const dynamic = "force-dynamic";

export default async function ConnectionsPage() {
  const [account, devices, assistants, studyProfile, headerList] = await Promise.all([
    getAccount(),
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

      <div className="label-mono mb-3 mt-9">Plan</div>
      {account && <Billing tier={account.tier} status={account.subscriptionStatus} />}

      <div className="label-mono mb-3 mt-9">Browsers</div>
      {devices.length === 0 ? (
        <div className="card p-6">
          <p className="text-[14px] text-ink-soft">
            No browser is connected yet. Syla reads Canvas through the session in your own browser,
            so it needs the extension signed in before anything can sync.
          </p>
          <Link
            href="/connect"
            className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-on-accent transition hover:bg-accent-ink"
          >
            <Plug size={13} /> Set up the extension
          </Link>
        </div>
      ) : (
        <div className="card divide-y divide-[var(--color-line-soft)] p-1">
          {devices.map((d) => (
            <div key={d.id} className="flex items-center justify-between px-4 py-3.5">
              <div className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-accent-soft text-accent-ink">
                  <Laptop size={15} />
                </span>
                <div>
                  <div className="text-[14px] font-medium text-ink">{d.label ?? "Browser"}</div>
                  <div className="text-[13px] text-ink-soft">
                    Last active {timeAgo(d.lastSeenAt)}
                  </div>
                </div>
              </div>
              <DisconnectDevice deviceId={d.id} label={d.label ?? "Browser"} />
            </div>
          ))}
        </div>
      )}

      <div className="label-mono mb-3 mt-9">Assistants</div>
      <AssistantConnect mcpUrl={mcpUrl} connections={assistants} />
      <p className="mt-2 px-1 text-[12.5px] text-ink-faint">
        {account && `Your plan allows ${account.limits.llmIntegrations} connected ${account.limits.llmIntegrations === 1 ? "assistant" : "assistants"}.`}
      </p>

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
