import { LoadingShell, Skeleton } from "@/components/Skeleton";
import { Page, PageHeader, SettingRow, SettingSection } from "@/components/ui";

function IntegrationGhost() {
  return (
    <span className="flex items-start gap-3">
      <Skeleton className="h-8 w-8 shrink-0 rounded-md" />
      <span className="pt-0.5">
        <Skeleton className="h-[14px] w-28" />
        <Skeleton className="mt-2 h-[12px] w-72 max-w-full" />
      </span>
    </span>
  );
}

export default function Loading() {
  return (
    <LoadingShell>
      <Page measure="read">
        <PageHeader
          eyebrow="Connections"
          title="Connections"
          description="Choose what continuously updates your academic state, then choose where you want to use it."
        />

        <SettingSection title="Academic state">
          {Array.from({ length: 4 }, (_, index) => (
            <SettingRow
              key={index}
              label={<IntegrationGhost />}
              control={<Skeleton className="h-5 w-9 rounded-full" />}
            />
          ))}
        </SettingSection>

        <SettingSection title="Assistants">
          {Array.from({ length: 3 }, (_, index) => (
            <SettingRow
              key={index}
              label={<IntegrationGhost />}
              control={<Skeleton className="h-[30px] w-20 rounded-full" />}
            />
          ))}
        </SettingSection>
      </Page>
    </LoadingShell>
  );
}
