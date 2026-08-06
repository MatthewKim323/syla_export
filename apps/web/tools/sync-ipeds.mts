/**
 * Download and transactionally import an IPEDS institution snapshot.
 *
 *   pnpm ipeds:sync             import the latest pinned release
 *   pnpm ipeds:sync -- --dry    download, parse, and validate only
 *   pnpm ipeds:sync -- --year=2025
 *
 * IPEDS publishes HD (directory) and IC (institutional characteristics)
 * separately. UNITID is the durable join key. Nothing is deleted during a
 * refresh because a user may still reference an institution omitted later.
 */
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import postgres from "postgres";
import { parse } from "csv-parse/sync";
import {
  academicCalendarFromIpedsCode,
  ipedsCalendarLabel,
} from "@syla/core";

const arg = (name: string) =>
  process.argv.slice(2).find((value) => value.startsWith(`--${name}=`))?.split("=")[1];

const year = Number(arg("year") ?? 2024);
const dryRun = process.argv.includes("--dry");
if (!Number.isInteger(year) || year < 2000 || year > 2100) {
  throw new Error(`Invalid IPEDS year: ${String(year)}`);
}

const directoryUrl = `https://nces.ed.gov/ipeds/datacenter/data/HD${year}.zip`;
const calendarUrl = `https://nces.ed.gov/ipeds/datacenter/data/IC${year}.zip`;

type CsvRow = Record<string, string>;
type InstitutionImport = {
  unit_id: number;
  name: string;
  aliases: string[];
  address: string | null;
  city: string;
  state: string;
  zip: string | null;
  website: string | null;
  sector: number | null;
  level: number | null;
  control: number | null;
  degree_granting: boolean;
  locale: number | null;
  institution_size: number | null;
  longitude: number | null;
  latitude: number | null;
  calendar_code: number | null;
  calendar_label: string | null;
  calendar: "quarter" | "semester" | null;
  data_year: number;
  source_current: boolean;
  search_text: string;
};

function clean(value: string | undefined): string | null {
  const result = value?.replace(/^\uFEFF/, "").trim();
  return !result || result === "-2" || result === "." ? null : result;
}

function integer(value: string | undefined): number | null {
  const result = clean(value);
  if (result === null) return null;
  const parsed = Number(result);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

function decimal(value: string | undefined): number | null {
  const result = clean(value);
  if (result === null) return null;
  const parsed = Number(result);
  return Number.isFinite(parsed) ? parsed : null;
}

function aliases(value: string | undefined, name: string): string[] {
  const seen = new Set<string>();
  return (clean(value) ?? "")
    .split(/\s{2,}|[;|]/)
    .map((alias) => alias.trim())
    .filter((alias) => {
      const key = alias.toLowerCase();
      if (!alias || key === name.toLowerCase() || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function normalizedSearch(parts: Array<string | null | undefined>): string {
  return parts
    .filter((part): part is string => Boolean(part))
    .join(" ")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase();
}

async function download(url: string, destination: string): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`IPEDS download failed (${response.status}): ${url}`);
  await writeFile(destination, Buffer.from(await response.arrayBuffer()));
}

function readCsv(zipPath: string, filename: string): CsvRow[] {
  const csv = execFileSync("unzip", ["-p", zipPath, filename], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  return parse(csv, {
    columns: (headers: string[]) => headers.map((header) => header.replace(/^\uFEFF/, "")),
    bom: true,
    skip_empty_lines: true,
    relax_column_count: false,
  }) as CsvRow[];
}

const work = await mkdtemp(path.join(tmpdir(), `syla-ipeds-${year}-`));
process.once("exit", () => rmSync(work, { recursive: true, force: true }));
const directoryZip = path.join(work, `HD${year}.zip`);
const calendarZip = path.join(work, `IC${year}.zip`);

console.log(`Downloading IPEDS ${year} directory and calendar files...`);
await Promise.all([
  download(directoryUrl, directoryZip),
  download(calendarUrl, calendarZip),
]);

const directory = readCsv(directoryZip, `HD${year}.csv`);
const calendarRows = readCsv(calendarZip, `IC${year}.csv`);
const calendars = new Map(
  calendarRows.map((row) => [integer(row.UNITID), integer(row.CALSYS)] as const)
);

const institutions: InstitutionImport[] = directory.map((row) => {
  const unitId = integer(row.UNITID);
  const name = clean(row.INSTNM);
  const city = clean(row.CITY);
  const state = clean(row.STABBR);
  if (unitId === null || !name || !city || !state) {
    throw new Error(`Malformed HD${year} row for UNITID ${row.UNITID ?? "unknown"}`);
  }

  const schoolAliases = aliases(row.IALIAS, name);
  const calendarCode = calendars.get(unitId) ?? null;
  const website = clean(row.WEBADDR);
  return {
    unit_id: unitId,
    name,
    aliases: schoolAliases,
    address: clean(row.ADDR),
    city,
    state,
    zip: clean(row.ZIP),
    website,
    sector: integer(row.SECTOR),
    level: integer(row.ICLEVEL),
    control: integer(row.CONTROL),
    degree_granting: row.DEGGRANT === "1",
    locale: integer(row.LOCALE),
    institution_size: integer(row.INSTSIZE),
    longitude: decimal(row.LONGITUD),
    latitude: decimal(row.LATITUDE),
    calendar_code: calendarCode,
    calendar_label: ipedsCalendarLabel(calendarCode),
    calendar: academicCalendarFromIpedsCode(calendarCode),
    data_year: year,
    source_current: true,
    search_text: normalizedSearch([name, ...schoolAliases, city, state, website]),
  };
});

const duplicateIds = institutions.length - new Set(institutions.map((row) => row.unit_id)).size;
if (institutions.length < 5_000 || duplicateIds > 0) {
  throw new Error(
    `IPEDS validation failed: ${institutions.length} rows, ${duplicateIds} duplicate UNITIDs`
  );
}

const counts = institutions.reduce<Record<string, number>>((result, institution) => {
  const key = institution.calendar_label ?? "Not reported";
  result[key] = (result[key] ?? 0) + 1;
  return result;
}, {});
console.log(`Validated ${institutions.length.toLocaleString()} institutions.`);
for (const [label, count] of Object.entries(counts).sort()) {
  console.log(`  ${label.padEnd(24)} ${count.toLocaleString()}`);
}

if (dryRun) {
  console.log("Dry run complete. Database unchanged.");
  process.exit(0);
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required unless --dry is supplied");
}

const sql = postgres(process.env.DATABASE_URL, {
  max: 1,
  prepare: false,
  ssl: "require",
});

const columns = [
  "unit_id",
  "name",
  "aliases",
  "address",
  "city",
  "state",
  "zip",
  "website",
  "sector",
  "level",
  "control",
  "degree_granting",
  "locale",
  "institution_size",
  "longitude",
  "latitude",
  "calendar_code",
  "calendar_label",
  "calendar",
  "data_year",
  "source_current",
  "search_text",
] as const;

try {
  await sql.begin(async (tx) => {
    await tx`create temporary table ipeds_import (like institutions including defaults) on commit drop`;

    for (let offset = 0; offset < institutions.length; offset += 500) {
      const batch = institutions.slice(offset, offset + 500);
      await tx`insert into ipeds_import ${tx(batch, ...columns)}`;
    }

    await tx`update institutions set source_current = false where source_current`;
    await tx`
      insert into institutions (
        unit_id, name, aliases, address, city, state, zip, website, sector,
        level, control, degree_granting, locale, institution_size, longitude,
        latitude, calendar_code, calendar_label, calendar, data_year,
        source_current, search_text
      )
      select
        unit_id, name, aliases, address, city, state, zip, website, sector,
        level, control, degree_granting, locale, institution_size, longitude,
        latitude, calendar_code, calendar_label, calendar, data_year,
        source_current, search_text
      from ipeds_import
      on conflict (unit_id) do update set
        name = excluded.name,
        aliases = excluded.aliases,
        address = excluded.address,
        city = excluded.city,
        state = excluded.state,
        zip = excluded.zip,
        website = excluded.website,
        sector = excluded.sector,
        level = excluded.level,
        control = excluded.control,
        degree_granting = excluded.degree_granting,
        locale = excluded.locale,
        institution_size = excluded.institution_size,
        longitude = excluded.longitude,
        latitude = excluded.latitude,
        calendar_code = excluded.calendar_code,
        calendar_label = excluded.calendar_label,
        calendar = excluded.calendar,
        data_year = excluded.data_year,
        source_current = true,
        search_text = excluded.search_text,
        imported_at = now(),
        updated_at = now()
    `;
    await tx`
      insert into institution_directory_releases (
        data_year, row_count, directory_url, calendar_url, imported_at
      ) values (${year}, ${institutions.length}, ${directoryUrl}, ${calendarUrl}, now())
      on conflict (data_year) do update set
        row_count = excluded.row_count,
        directory_url = excluded.directory_url,
        calendar_url = excluded.calendar_url,
        imported_at = now()
    `;
  });
} finally {
  await sql.end();
}

console.log(`Imported IPEDS ${year}: ${institutions.length.toLocaleString()} institutions.`);
