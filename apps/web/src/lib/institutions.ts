import type { AcademicCalendar } from "@syla/core";

export interface InstitutionSearchResult {
  unitId: number;
  name: string;
  city: string;
  state: string;
  website: string | null;
  calendarCode: number | null;
  calendarLabel: string | null;
  calendar: AcademicCalendar | null;
}
