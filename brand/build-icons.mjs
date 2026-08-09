/**
 * Derive every shipped icon from the source art.
 *
 *   pnpm add -Dw sharp && node brand/build-icons.mjs
 *
 * sharp is not a declared dependency because nothing at runtime needs it. This
 * runs when the brand art changes, which so far is once, and the outputs are
 * committed, so a checkout never has to run it.
 *
 * The source PNGs are large and carry a wide soft glow in their alpha channel.
 * Trimming that glow is the whole reason this script exists: left in, it is
 * most of a 32px favicon and the mark renders as a smudge with a hole in it.
 *
 * Everything under apps/web/public and apps/extension/icons is generated. Edit
 * the art in brand/ and re-run this rather than touching the outputs, or the
 * next run silently reverts the change.
 */
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

let sharp;
try {
  ({ default: sharp } = await import("sharp"));
} catch {
  console.error(
    "sharp is not installed. It is a one-off tool for this script, not a\n" +
      "dependency of the app:\n\n  pnpm add -Dw sharp && node brand/build-icons.mjs\n"
  );
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const PUBLIC = resolve(repo, "apps/web/public");
const EXT = resolve(repo, "apps/extension/icons");

/**
 * Threshold is deliberately high. The glow is faint alpha and has to be treated
 * as background; a low threshold keeps it and defeats the point.
 */
const trim = (file) => sharp(resolve(here, file)).trim({ threshold: 40 }).toBuffer();

/**
 * A small app icon, drawn rather than downscaled.
 *
 * The supplied squircle carries a lot of internal margin: the cube fills a bit
 * over half its width, which is right at 512px and illegible at 16, where it
 * leaves roughly seven pixels of mark and reads as a navy blob in the toolbar.
 *
 * Real icon sets ship a different optical treatment per size for exactly this
 * reason, so the small end is composited here: the bare mark at 76% on the
 * brand navy, in a squircle at the same 22% corner radius. Same visual
 * language, tuned to a size where the original stops working.
 */
async function smallAppIcon(size) {
  const inner = Math.round(size * 0.76);
  const r = Math.round(size * 0.22);
  const ground = Buffer.from(
    `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${r}" ry="${r}" fill="#061A3B"/></svg>`
  );
  const glyph = await sharp(mark)
    .resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    // The cube is near-black and the ground is navy. At this scale the two
    // collapse into one shape, so the mark is lifted the same way the dark
    // sidebar cut is.
    .linear(1.5, 92)
    .toBuffer();
  return sharp(ground)
    .composite([{ input: glyph, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/**
 * Centre artwork on a transparent square.
 *
 * `fit: contain` rather than `fill`. The squircle is drawn 680x692, twelve
 * pixels off square, and stretching it to fit would be distorting brand art to
 * save a margin that measures a fifth of a pixel at favicon size.
 */
async function square(buf, size, pad) {
  const inner = Math.round(size * (1 - pad * 2));
  const resized = await sharp(buf)
    .resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();
  return sharp({
    create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: resized, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

const mark = await trim("logo_transparent.png");

/**
 * The square app icon: the mark on its own navy ground, in a squircle.
 *
 * This is the cut for every context that renders an icon against a surface we
 * do not control — a browser tab, a Chrome toolbar, an iOS home screen, a
 * social card, a floating panel on someone else's page. Because it carries its
 * own background it needs no light and dark variants at all, which removes the
 * lifted derivation those contexts previously depended on.
 *
 * The bare mark stays the cut for Syla's own sidebar, where it sits beside our
 * wordmark on our own page. A squircle there reads as an app icon pasted into a
 * sidebar, which is the thing docs/SURFACE.md §3.1 exists to prevent.
 */
const appIcon = await trim("syla_webicon.png");

/**
 * The lockup exists in two cuts, and the file names are the confusing way
 * round: `syla_light_transparent` is the *dark-ink* drawing, meant for a light
 * ground. Named here by the theme each one is for, not by what colour it is,
 * so the call sites read correctly.
 */
const lockupForLight = await trim("syla_light_transparent.png");
const lockupForDark = await trim("syla_dark_transparent.png");

// Tab, home screen, and social card. Zero padding: the squircle is the icon's
// own shape, and insetting it inside a transparent frame makes it render
// smaller than every neighbouring favicon.
for (const size of [128, 180, 512]) {
  await sharp(await square(appIcon, size, 0)).toFile(resolve(PUBLIC, `icon-${size}.png`));
}
await sharp(await smallAppIcon(32)).toFile(resolve(PUBLIC, "icon-32.png"));
await sharp(await smallAppIcon(32)).toFile(resolve(PUBLIC, "favicon.png"));

// The bare mark, for the sidebar only. 10% padding so it is not flush against
// the wordmark beside it.
await sharp(await square(mark, 64, 0.1)).toFile(resolve(PUBLIC, "icon-64.png"));

/**
 * The lift that makes the mark survive a dark ground.
 *
 * Measured on the source: the cube averages 40/255 luminance and peaks at 90.
 * The dark canvas is 25. Placed as drawn it is a black shape on a black field.
 *
 * `linear(a, b)` applies `a·x + b` per channel, chosen to carry 40 to roughly
 * 150 and 90 to roughly 230: bright enough to read at 26px in the rail, and
 * short of white so the faceting and the navy face both survive.
 *
 * This is a derivation, not art direction. If the real dark-ground mark ever
 * arrives, drop it in as logo_dark_transparent.png and read it here instead.
 */
const DARK_LIFT = [1.6, 86];

const markOnDark = await sharp(mark).linear(...DARK_LIFT).toBuffer();
await sharp(await square(markOnDark, 64, 0.1)).toFile(resolve(PUBLIC, "icon-64-dark.png"));

/**
 * Where the mark ends and the word begins, found rather than hardcoded.
 *
 * Scans for the first fully empty column after the ink starts. The lockup is
 * a cube, a gap, then "Syla", so that column is the gap, and measuring it means
 * the split survives the art being redrawn at a different proportion.
 */
async function markWidthOf(lockup) {
  const { data, info } = await sharp(lockup).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const hasInk = (x) => {
    for (let y = 0; y < info.height; y++) {
      if (data[(y * info.width + x) * info.channels + 3] > 40) return true;
    }
    return false;
  };
  let x = 0;
  while (x < info.width && !hasInk(x)) x++;
  while (x < info.width && hasInk(x)) x++;
  return x;
}

/**
 * The same lift, applied to the lockup's mark and to nothing else.
 *
 * The supplied dark lockup has light lettering and a near-black cube, so
 * shipping it as drawn produced a floating wordmark with nothing beside it:
 * measured on the output, the mark sat 2 luminance points off its ground where
 * the light cut sits 213 off its own. The bare mark above was fixed for exactly
 * this reason and the lockup was not, which is why this constant is now shared
 * rather than written twice.
 *
 * Region-limited on purpose. Lifting the whole lockup also drives the lettering
 * from 231 to a clipped 255, and pure white is brighter than `--ink` (#F0EEE9),
 * so the wordmark would stop matching the text beside it.
 */
async function liftLockupMark(lockup) {
  const markWidth = await markWidthOf(lockup);
  const { height } = await sharp(lockup).metadata();
  const liftedMark = await sharp(lockup)
    .extract({ left: 0, top: 0, width: markWidth, height })
    .linear(...DARK_LIFT)
    .toBuffer();
  return sharp(lockup)
    .composite([{ input: liftedMark, left: 0, top: 0 }])
    .toBuffer();
}

// Wordmark, one cut per theme, at 2x for the login and waitlist pages. The
// swap happens in CSS (`.cut-light` / `.cut-dark`) so there is no flash and no
// JavaScript; see components/ui/Brand.tsx.
for (const [src, name] of [
  [lockupForLight, "wordmark-light"],
  [await liftLockupMark(lockupForDark), "wordmark-dark"],
]) {
  for (const [suffix, height] of [["", 96], ["@2x", 192]]) {
    await sharp(src)
      .resize({ height, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toFile(resolve(PUBLIC, `${name}${suffix}.png`));
  }
}

// Extension. The app icon throughout: a Chrome toolbar is light or dark
// depending on the browser theme, and the in-page panel sits on ChatGPT in
// either of theirs. An icon carrying its own ground is correct in all four
// without a second cut, which is why there is no longer an icon32-dark.
for (const size of [16, 32]) {
  await sharp(await smallAppIcon(size)).toFile(resolve(EXT, `icon${size}.png`));
}
for (const size of [48, 128]) {
  await sharp(await square(appIcon, size, 0)).toFile(resolve(EXT, `icon${size}.png`));
}

console.log("icons written to apps/web/public and apps/extension/icons");
