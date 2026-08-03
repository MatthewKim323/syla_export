import { CourseTabSkeleton } from "@/components/CourseTabSkeleton";

export default function Loading() {
  return <CourseTabSkeleton active="Lectures" groups={2} />;
}
