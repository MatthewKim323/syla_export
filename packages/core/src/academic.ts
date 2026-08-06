import { z } from "zod";

export const AcademicCalendar = z.enum(["quarter", "semester"]);
export type AcademicCalendar = z.infer<typeof AcademicCalendar>;

export const IPEDS_CALENDAR_LABELS = {
  1: "Semester",
  2: "Quarter",
  3: "Trimester",
  4: "Four-one-four",
  5: "Hybrid/mixed",
  6: "Differs by program",
  7: "Continuous",
} as const;

export type IpedsCalendarCode = keyof typeof IPEDS_CALENDAR_LABELS;

export function ipedsCalendarLabel(code: number | null | undefined): string | null {
  return code && code in IPEDS_CALENDAR_LABELS
    ? IPEDS_CALENDAR_LABELS[code as IpedsCalendarCode]
    : null;
}

/** Only the two product calendars map directly. Everything else needs confirmation. */
export function academicCalendarFromIpedsCode(
  code: number | null | undefined
): AcademicCalendar | null {
  if (code === 1) return "semester";
  if (code === 2) return "quarter";
  return null;
}

/**
 * Conservative launch directory used only to prefill onboarding.
 *
 * The student always confirms the result. A false positive here costs more
 * than asking one extra question, so unknown schools deliberately return null.
 */
const QUARTER_SCHOOLS = [
  /(^|\.)ucsb\.edu$/,
  /(^|\.)ucla\.edu$/,
  /(^|\.)ucsd\.edu$/,
  /(^|\.)uci\.edu$/,
  /(^|\.)ucr\.edu$/,
  /(^|\.)ucdavis\.edu$/,
  /(^|\.)ucsc\.edu$/,
  /(^|\.)stanford\.edu$/,
  /(^|\.)northwestern\.edu$/,
  /(^|\.)uchicago\.edu$/,
  /(^|\.)dartmouth\.edu$/,
];

export function academicCalendarLabel(calendar: AcademicCalendar): "Quarter" | "Semester" {
  return calendar === "quarter" ? "Quarter" : "Semester";
}

export function inferAcademicCalendar(input: string | null | undefined): AcademicCalendar | null {
  if (!input) return null;
  const value = input.trim().toLowerCase();
  let hostname = value;
  try {
    hostname = new URL(value.includes("://") ? value : `https://${value}`).hostname;
  } catch {
    // A school name is not a URL. Match only explicit, reviewed names below.
  }

  if (QUARTER_SCHOOLS.some((pattern) => pattern.test(hostname))) return "quarter";
  if (/\b(uc santa barbara|ucsb|ucla|uc san diego|ucsd|uc irvine|uc riverside|uc davis|uc santa cruz|stanford|northwestern|university of chicago|dartmouth)\b/.test(value)) {
    return "quarter";
  }
  return null;
}
