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

/** Centre the mark on a transparent square with a little breathing room. */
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
 * The lockup exists in two cuts, and the file names are the confusing way
 * round: `syla_light_transparent` is the *dark-ink* drawing, meant for a light
 * ground. Named here by the theme each one is for, not by what colour it is,
 * so the call sites read correctly.
 */
const lockupForLight = await trim("syla_light_transparent.png");
const lockupForDark = await trim("syla_dark_transparent.png");

// Web. 10% padding so the mark is not flush to the edge of a favicon or an
// avatar crop.
for (const size of [32, 64, 128, 180, 512]) {
  await sharp(await square(mark, size, 0.1)).toFile(resolve(PUBLIC, `icon-${size}.png`));
}
await sharp(await square(mark, 32, 0.1)).toFile(resolve(PUBLIC, "favicon.png"));

/**
 * A lifted cut of the mark, for dark grounds.
 *
 * Measured on the source: the cube averages 40/255 luminance and peaks at 90.
 * The dark canvas is 25. Placed as drawn it is a black shape on a black field,
 * which is why the supplied dark lockup reads as a floating wordmark with
 * nothing beside it.
 *
 * `linear(a, b)` applies `a·x + b` per channel, chosen to carry 40 to roughly
 * 150 and 90 to roughly 230: bright enough to read at 26px in the rail, and
 * short of white so the faceting and the navy face both survive.
 *
 * This is a derivation, not art direction. If the real dark-ground mark ever
 * arrives, drop it in as logo_dark_transparent.png and read it here instead.
 */
const markOnDark = await sharp(mark).linear(1.6, 86).toBuffer();
for (const size of [32, 64, 128]) {
  await sharp(await square(markOnDark, size, 0.1)).toFile(
    resolve(PUBLIC, `icon-${size}-dark.png`)
  );
}

// Wordmark, one cut per theme, at 2x for the login and waitlist pages. The
// swap happens in <picture> so there is no flash and no JavaScript.
for (const [src, name] of [
  [lockupForLight, "wordmark-light"],
  [lockupForDark, "wordmark-dark"],
]) {
  for (const [suffix, height] of [["", 96], ["@2x", 192]]) {
    await sharp(src)
      .resize({ height, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toFile(resolve(PUBLIC, `${name}${suffix}.png`));
  }
}

// Extension. Tighter padding: Chrome already insets a toolbar icon, so matching
// the web padding leaves the mark looking shrunken next to every other icon.
for (const size of [16, 32, 48, 128]) {
  await sharp(await square(mark, size, 0.08)).toFile(resolve(EXT, `icon${size}.png`));
}

// The in-page panel renders on ChatGPT's dark theme, where the mark as drawn is
// invisible for the reason above. Only 32 is needed: the panel shows it once.
await sharp(await square(markOnDark, 32, 0.08)).toFile(resolve(EXT, "icon32-dark.png"));

console.log("icons written to apps/web/public and apps/extension/icons");
