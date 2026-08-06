import {
  academicCalendarFromIpedsCode,
  inferAcademicCalendar,
  ipedsCalendarLabel,
  maxFileBytes,
  SUBSCRIPTION_PLANS,
} from "@syla/core";

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}  got=${String(actual)} want=${String(expected)}`);
}

check("UCSB Canvas host prefills quarter", inferAcademicCalendar("https://canvas.ucsb.edu"), "quarter");
check("UCSB school name prefills quarter", inferAcademicCalendar("UC Santa Barbara"), "quarter");
check("unknown school requires confirmation", inferAcademicCalendar("Example State University"), null);
check("IPEDS semester maps directly", academicCalendarFromIpedsCode(1), "semester");
check("IPEDS quarter maps directly", academicCalendarFromIpedsCode(2), "quarter");
check("IPEDS trimester stays unresolved", academicCalendarFromIpedsCode(3), null);
check("IPEDS mixed calendar stays unresolved", academicCalendarFromIpedsCode(5), null);
check("IPEDS continuous label is preserved", ipedsCalendarLabel(7), "Continuous");
check("unknown IPEDS calendar is null", ipedsCalendarLabel(99), null);
check("monthly subscription is $7.99", SUBSCRIPTION_PLANS.monthly.priceCents, 799);
check("three-month subscription is $19.99", SUBSCRIPTION_PLANS.three_month.priceCents, 1999);
check("four-month subscription is $24.99", SUBSCRIPTION_PLANS.four_month.priceCents, 2499);
check("Pro uploads match the 50 MB storage ceiling", maxFileBytes("pro"), 50 * 1024 * 1024);

if (failures) process.exit(1);
console.log("\nall passed");
