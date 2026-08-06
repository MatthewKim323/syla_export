import Link from "next/link";
import { subscriptionPlanForInterval } from "@syla/core";
import { getAccount, getCurrentTerm } from "@/lib/queries";
import { AcademicProfileForm } from "@/components/AcademicProfileForm";
import { TermConfirmationForm } from "@/components/TermConfirmationForm";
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
      <PageHeader
        title="Settings"
        description="Your account, school, and data controls."
      />

      <SettingSection title="Account">
        <SettingRow label="Email" control={<SettingValue>{account.email}</SettingValue>} />
        <SettingRow
          label="Plan"
          control={
            <span className="inline-flex items-center gap-2">
              <SettingValue>
                {account.tier !== "free" && account.subscription && billingPlan
                  ? `Syla Pro · ${billingPlan.label}`
                  : "Free"}
              </SettingValue>
              {account.tier !== "free" && <Chip tone="good">Active</Chip>}
              <Link href="/settings/plan" className="text-[13px] text-accent-ink hover:text-accent">
                Manage
              </Link>
            </span>
          }
        />
        <SettingRow
          label="Connections"
          description="Canvas and the AI assistants using your classes."
          control={
            <Link href="/connections" className="text-[13px] text-accent-ink hover:text-accent">
              Manage
            </Link>
          }
        />
      </SettingSection>

      <SettingSection
        title="School"
        description="This determines whether Syla uses quarter or semester language."
      >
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
          description="Review assistant activity, learning memory, exports, and account deletion."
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
