import { Page, PageHeader } from "@/components/ui";

export default function ChangesLoading() {
  return (
    <Page>
      <PageHeader eyebrow="Term" title="Changes" description="Loading meaningful updates..." />
      <div className="mt-8 space-y-3">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="h-16 animate-pulse rounded-md bg-surface-2" />
        ))}
      </div>
    </Page>
  );
}
