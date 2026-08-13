import Link from "next/link";
import { subscriptionPlanForInterval } from "@syla/core";
import { getAccount, getCurrentTerm } from "@/lib/queries";
import { AcademicProfileForm } from "@/components/AcademicProfileForm";
import { TermConfirmationForm } from "@/components/TermConfirmationForm";
import { SetPassword } from "@/components/SetPassword";
import { AlertsSwitch } from "@/components/AlertsSwitch";
import {
  Chip,
  SettingRow,
  SettingSection,
  SettingValue,
  EmptyLine,
  Page,
  PageHeader,
} from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * Account, academic profile, and the record of what left it.
 *
 * The activity section is the important half. docs/PRODUCT.md §35 promises a
 * student knows what is connected and what is shared, and the second half of
 * that was previously unanswerable: a student could see an assistant held a
 * token and had no way to learn what it had read.
 *
 * Per-tool permission switches were deliberately deferred in favour of this
 * (docs/OVERHAUL.md §0.1). A switchboard is a promise about the future; a log
 * is evidence about the past, and evidence is what earns trust.
 */
export default async function SettingsPage() {
  const [account, currentTerm] = await Promise.all([getAccount(), getCurrentTerm()]);

  if (!account) {
    return (
      <Page measure="read">
        <PageHeader eyebrow="Settings" title="Settings" />
        <EmptyLine>No account found for this session.</EmptyLine>
      </Page>
    );
  }

  const billingPlan = subscriptionPlanForInterval(
    account.subscription?.intervalMonths ?? null
  );

  return (
    <Page measure="read">
      <PageHeader title="Settings" />

      <SettingSection title="Account">
        <SettingRow label="Email" control={<SettingValue>{account.email}</SettingValue>} />
        <SettingRow
          label="Plan"
          control={
            <span className="inline-flex items-center gap-2">
              {/* Tier and cadence are two different facts and this row used to
                  need both to name either. `users.tier` says what the account
                  is entitled to; the billing columns only exist once Stripe has
                  charged somebody. An account granted Pro directly has the
                  first and not the second, so requiring a subscription to print
                  "Syla Pro" rendered it as "Free" while the chip beside it,
                  which reads the tier alone, said Active.

                  That is not an edge case: it is every comped account, which
                  right now means the founder, every pilot student, and the demo
                  account app reviewers sign in to. */}
              <SettingValue>
                {account.tier === "free"
                  ? "Free"
                  : billingPlan
                    ? `Syla Pro · ${billingPlan.label}`
                    : "Syla Pro"}
              </SettingValue>
              {account.tier !== "free" && <Chip tone="good">Active</Chip>}
              <Link href="/settings/plan" className="text-[13px] text-accent-ink hover:text-accent">
                Manage
              </Link>
            </span>
          }
        />
        <SettingRow
          label="Password"
          description="Optional. Sign in without waiting for an emailed link."
          control={<SetPassword />}
        />
        <SettingRow
          label="Connections"
          control={
            <Link href="/connections" className="text-[13px] text-accent-ink hover:text-accent">
              Manage
            </Link>
          }
        />
        {/*
          * The only email Syla sends, and the only one it needs to.
          *
          * Described by consequence rather than by mechanism: a student does not
          * care that a background job noticed a timestamp, they care that their
          * assistant has started answering from an old copy of the class.
          */}
        <SettingRow
          label="Sync alerts"
          description="Email me when a class stops syncing, so answers do not quietly go out of date."
          control={<AlertsSwitch initialEnabled={account.alertsEnabled} />}
        />
      </SettingSection>

      <SettingSection title="School">
        <SettingRow label="School and calendar">
          <AcademicProfileForm
            institution={account.institution ?? ""}
            institutionUnitId={account.institutionUnitId}
            calendar={account.academicCalendar}
            compact
          />
        </SettingRow>
        <SettingRow
          label="Current term"
          description={currentTerm?.label ?? "Sync Canvas to detect it."}
        >
          {currentTerm && (
            <TermConfirmationForm
              termId={currentTerm.id}
              initialEnd={currentTerm.endsOn ?? ""}
            />
          )}
        </SettingRow>
      </SettingSection>

      <SettingSection title="Privacy & data">
        <SettingRow
          label="Manage your data"
          control={
            <Link
              href="/settings/data"
              className="text-[13px] text-accent-ink hover:text-accent"
            >
              Open
            </Link>
          }
        />
      </SettingSection>
    </Page>
  );
}
