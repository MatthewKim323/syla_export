import { Page } from "@/components/ui";

export default function CourseChangesLoading() {
  return (
    <Page>
      <div className="h-32 animate-pulse rounded-md bg-surface-2" />
      <div className="mt-8 h-64 animate-pulse rounded-md bg-surface-2" />
    </Page>
  );
}
