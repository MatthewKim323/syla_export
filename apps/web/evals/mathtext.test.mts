/**
 * Math reconstruction tests.
 *
 * The geometry below is copied from a real slide: page 8 of
 * "23. Factor Demand.pdf", measured with pdf.js. The expected output is what a
 * student reading that slide sees, so these assert against the document rather
 * than against whatever the code happens to produce.
 */
import { reconstructLine, reconstructPage, type GlyphItem } from "@syla/core";

let fail = 0;
const check = (what: string, got: string, want: string) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}\n       got  ${JSON.stringify(got)}${ok ? "" : `\n       want ${JSON.stringify(want)}`}`);
};

const g = (str: string, x: number, y: number, size: number): GlyphItem => ({ str, x, y, size });

// Y = K^(1/4) L^(1/2), the line that came out as "Y= K Τ1 4L Τ1 2".
check("Cobb-Douglas production function",
  reconstructLine([
    g("Y", 100, 349.1, 30), g("= K", 120, 349.1, 30),
    g("Τ", 175, 361.0, 22), g("1 4", 182, 360.1, 22),
    g("L", 210, 349.1, 30),
    g("Τ", 225, 361.0, 22), g("1 2", 232, 360.1, 22),
  ]),
  "Y= K^(1/4)L^(1/2)");

// A stacked fraction: 1 above, 2 below, both full size.
check("stacked fraction becomes inline",
  reconstructLine([
    g("p", 100, 218.6, 30),
    g("1", 118, 236.1, 22), g("2", 118, 203.4, 22),
  ]),
  "p(1/2)");

// Subscripts: VMP_L.
check("subscript is marked",
  reconstructLine([g("VMP", 100, 218.6, 30), g("L", 150, 211.1, 20), g("=", 160, 218.6, 30)]),
  "VMP_L=");

// Negative exponent, which carries its sign into the fraction.
check("negative fractional exponent",
  reconstructLine([g("L", 100, 218.6, 30), g("Τ", 115, 230.4, 22), g("−1 2", 122, 229.6, 22)]),
  "L^(-1/2)".replace("-", "−"));

// Multi-character subscript.
check("multi-character subscript",
  reconstructLine([g("L", 100, 42.4, 30), g("SR", 112, 53.4, 22), g("(p)", 130, 42.4, 30)]),
  "L^(SR)(p)");

// --- the safety property: ordinary prose must pass through untouched --------
check("ordinary text is unchanged",
  reconstructLine([g("Two inputs: capital, K, and labor, L", 100, 406.8, 30)]),
  "Two inputs: capital, K, and labor, L");

check("a heading is not treated as a script",
  reconstructLine([g("A Cobb Douglas Example", 100, 486.2, 35.1)]),
  "A Cobb Douglas Example");

// A single large glyph among small ones must not turn the line into scripts.
check("one tall bracket does not reclassify the line",
  reconstructLine([g("f(x) = ", 100, 200, 12), g("[", 150, 200, 24), g("a + b", 160, 200, 12)]),
  "f(x) = [a + b");

// --- page assembly ----------------------------------------------------------
const page = reconstructPage([
  g("A Cobb Douglas Example", 100, 486.2, 35.1),
  g("Y", 100, 349.1, 30), g("= K", 120, 349.1, 30),
  g("Τ", 175, 361.0, 22), g("1 4", 182, 360.1, 22),
  g("L", 210, 349.1, 30), g("Τ", 225, 361.0, 22), g("1 2", 232, 360.1, 22),
  g("Two inputs: capital, K, and labor, L", 100, 406.8, 30),
]);
check("page keeps reading order and pairs exponents with their line",
  page,
  "A Cobb Douglas Example\nTwo inputs: capital, K, and labor, L\nY= K^(1/4)L^(1/2)");

// A base carrying both a subscript and a superscript looks identical to a
// fraction in the text layer. Typography separates them: scripts are
// asymmetric about the baseline, a fraction is centred on its bar.
check("sub and superscript on one base is not a fraction",
  reconstructLine([
    g("x", 100, 200, 30),
    g("2", 118, 213.5, 20),  // +13.5, a normal superscript rise
    g("i", 118, 194.0, 20),  // -6.0, a normal subscript drop
  ]),
  "x^2_i");

// --- degenerate inputs ------------------------------------------------------
check("empty input", reconstructPage([]), "");
check("whitespace only", reconstructLine([g("   ", 0, 0, 12)]), "");

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
