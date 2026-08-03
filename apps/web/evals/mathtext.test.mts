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
/**
 * Compare ignoring inter-term spacing.
 *
 * The x positions below are measured from the real slide; the glyph widths are
 * not, because pdf.js reports them per run and they were not recorded. Whether
 * "K^(1/4) L^(1/2)" carries a space between the factors therefore depends on a
 * fixture value rather than on the document, and both readings are correct
 * notation. Word spacing has its own tests, which use widths deliberately.
 */
const checkMath = (what: string, got: string, want: string) => {
  const norm = (v: string) => v.replace(/[ \t]+/g, "");
  const ok = norm(got) === norm(want);
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}\n       got  ${JSON.stringify(got)}${ok ? "" : `\n       want ${JSON.stringify(want)}`}`);
};

const check = (what: string, got: string, want: string) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}\n       got  ${JSON.stringify(got)}${ok ? "" : `\n       want ${JSON.stringify(want)}`}`);
};

const g = (str: string, x: number, y: number, size: number, width?: number): GlyphItem =>
  ({ str, x, y, size, width: width ?? str.length * size * 0.5 });

// Y = K^(1/4) L^(1/2), the line that came out as "Y= K Τ1 4L Τ1 2".
checkMath("Cobb-Douglas production function",
  reconstructLine([
    g("Y", 100, 349.1, 30), g("= K", 120, 349.1, 30),
    g("Τ", 175, 361.0, 22), g("1 4", 182, 360.1, 22),
    g("L", 210, 349.1, 30),
    g("Τ", 225, 361.0, 22), g("1 2", 232, 360.1, 22),
  ]),
  "Y= K^(1/4) L^(1/2)");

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

// --- word spacing -----------------------------------------------------------
// PDFs mostly do not write spaces. Each word is its own positioned run and the
// gap between runs is the space, so concatenating them gave
// "leastsquaresusingmatrices" on a real textbook.
check("a gap between runs becomes a space",
  reconstructLine([
    g("least", 100, 200, 10, 24),
    g("squares", 128, 200, 10, 34),
    g("using", 166, 200, 10, 24),
  ]),
  "least squares using");

check("touching runs are not split",
  reconstructLine([g("regres", 100, 200, 10, 30), g("sion", 130, 200, 10, 20)]),
  "regression");

check("an existing space is not doubled",
  reconstructLine([g("hello ", 100, 200, 10, 30), g("world", 132, 200, 10, 25)]),
  "hello world");

check("no space is inserted inside an exponent",
  reconstructLine([g("K", 100, 349.1, 30, 18), g("Τ", 175, 361, 22, 8), g("1 4", 182, 360.1, 22, 16)]),
  "K^(1/4)");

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
checkMath("page keeps reading order and pairs exponents with their line",
  page,
  "A Cobb Douglas Example\nTwo inputs: capital, K, and labor, L\nY= K^(1/4) L^(1/2)");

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

// PDF producers fake bold by stamping a glyph two or three times a fraction of
// a point apart, which reads as "ppartial" and "xx1" on real economics slides.
check("an overstruck glyph is not doubled",
  reconstructLine([
    g("\u1D45D", 100, 200, 12, 7),
    g("\u1D45D", 100.6, 200, 12, 7),
    g("(x)", 108, 200, 12, 18),
  ]),
  "\u1D45D(x)");

// pdf.js sometimes merges the overstrike into one run, so it arrives already
// doubled inside a single string and cannot be caught by comparing items.
check("a doubled math glyph inside one run is collapsed",
  reconstructLine([g("\u{1D45D}\u{1D45D}(\u{1D465}\u{1D465}1)", 100, 200, 12, 40)]),
  "\u{1D45D}(\u{1D465}1)");

check("ordinary doubled letters are untouched",
  reconstructLine([g("assess the toll", 100, 200, 12, 70)]),
  "assess the toll");

check("but a genuine repeated letter survives",
  reconstructLine([g("l", 100, 200, 12, 4), g("l", 104, 200, 12, 4)]),
  "ll");

// --- degenerate inputs ------------------------------------------------------
check("empty input", reconstructPage([]), "");
check("whitespace only", reconstructLine([g("   ", 0, 0, 12)]), "");

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
