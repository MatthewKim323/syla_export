/**
 * Dataset profiling tests.
 *
 * The profiler only ever sees the first few tens of kilobytes of a file that
 * may be 659MB, so most of these are about being honest under truncation:
 * never claiming an exact row count, never letting a half-read final line
 * poison a column, and never implying Syla can compute on data it did not read.
 */
import { profileDataset, describeDataset, detectDelimiter, splitDelimited } from "@syla/core";

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

// --- 1. quoted fields containing the delimiter -----------------------------
check("a quoted comma stays inside its field",
  JSON.stringify(splitDelimited('1,"Smith, John",22', ",")) === '["1","Smith, John","22"]',
  JSON.stringify(splitDelimited('1,"Smith, John",22', ",")));
check("doubled quotes are an escape",
  splitDelimited('a,"she said ""hi""",b', ",")[1] === 'she said "hi"');

// --- 2. delimiter detection prefers consistency over frequency -------------
// A semicolon file whose text column is full of commas. Counting commas wins;
// counting consistent splits does not.
const semi = [
  "id;name;note",
  "1;Ada;likes apples, pears, and plums",
  "2;Alan;likes cake, tea, and biscuits",
];
check("consistency beats raw count", detectDelimiter(semi) === ";", detectDelimiter(semi));

// --- 3. a real profile -----------------------------------------------------
const titanic = [
  "survived,pclass,sex,age,fare,embarked",
  "0,3,male,22,7.25,S",
  "1,1,female,38,71.28,C",
  "1,3,female,26,7.92,S",
  "1,1,female,35,53.1,S",
  "0,3,male,35,8.05,S",
  "0,1,male,,51.86,S",
  "0,3,male,2,21.07,S",
  "1,3,female,27,11.13,S",
  "1,2,female,14,30.07,C",
  "partial-row-that-was-cut-off",
].join("\n");

const p = profileDataset({ head: titanic, byteSize: 60_000, truncated: true })!;
check("it profiles a real csv", !!p);
check("the cut-off final line is dropped", p.rowsSampled === 9, `${p.rowsSampled} rows`);
check("finds every column", p.columns.length === 6, `${p.columns.length}`);

const byName = Object.fromEntries(p.columns.map((c) => [c.name, c]));
check("0/1 is a flag, not a number", byName.survived?.type === "boolean", byName.survived?.type);
check("sex is categorical with its values listed",
  byName.sex?.type === "categorical" && !!byName.sex.categories?.includes("female"),
  byName.sex?.categories?.join("/") ?? "");
check("fare is decimal", byName.fare?.type === "number", byName.fare?.type);
check("age is whole numbers", byName.age?.type === "integer", byName.age?.type);
check("a blank age is counted as missing", (byName.age?.missingRate ?? 0) > 0, String(byName.age?.missingRate));

// --- 4. row count is an estimate, and says so ------------------------------
check("truncated reads extrapolate rather than undercount", (p.estimatedRows ?? 0) > p.rowsSampled, `${p.estimatedRows}`);
const whole = profileDataset({ head: titanic, byteSize: 300, truncated: false })!;
check("a complete read claims no estimate", whole.estimatedRows === null);

const text = describeDataset("titanic.csv", p);
check("the description says the count is approximate", text.includes("roughly") && text.includes("estimate"), "");
check("it names the columns verbatim for keyword search", text.includes("survived, pclass, sex"), "");
check("it lists category values", text.includes('"female"'), "");
check("and refuses to imply it can compute on the rows",
  text.includes("cannot compute statistics"), "");

// --- 5. things that are not datasets ---------------------------------------
check("prose is not a dataset", profileDataset({ head: "Hello there.\nThis is a paragraph.\n", byteSize: 40, truncated: false }) === null);
check("a single line is not a dataset", profileDataset({ head: "a,b,c\n", byteSize: 6, truncated: false }) === null);
check("empty input is not a dataset", profileDataset({ head: "", byteSize: 0, truncated: false }) === null);

// --- 6. the extension must not read the whole file -------------------------
// The entire feature rests on this. If the head read ever becomes a full
// download, every test above still passes while a student's sync pulls a
// gigabyte of survey rows over their connection.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const sync = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../extension/sync.js"),
  "utf8"
);
check("the head read is capped", /SYLA_HEAD_BYTES\s*=\s*\d+\s*\*\s*1024/.test(sync));
check("it streams and stops rather than buffering the file", sync.includes("getReader()") && sync.includes("reader.cancel()"));
check("it stops at the cap, not at the end of the body", /while \(read < SYLA_HEAD_BYTES\)/.test(sync));
check("it never calls arrayBuffer on a dataset", !/sylaFetchFileHead[\s\S]{0,1200}arrayBuffer/.test(sync));
check("a short file is not falsely reported truncated", /truncated = read >= SYLA_HEAD_BYTES/.test(sync));
check("datasets only profile with a granted origin", /origin && body\.needHeads/.test(sync));

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
