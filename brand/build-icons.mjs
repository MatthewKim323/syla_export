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
const lockup = await trim("syla_transparent.png");

// Web. 10% padding so the mark is not flush to the edge of a favicon or an
// avatar crop.
for (const size of [32, 64, 128, 180, 512]) {
  await sharp(await square(mark, size, 0.1)).toFile(resolve(PUBLIC, `icon-${size}.png`));
}
await sharp(await square(mark, 32, 0.1)).toFile(resolve(PUBLIC, "favicon.png"));

// Wordmark, height-constrained for the login and waitlist pages.
for (const [name, height] of [["wordmark.png", 96], ["wordmark@2x.png", 192]]) {
  await sharp(lockup)
    .resize({ height, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toFile(resolve(PUBLIC, name));
}

// Extension. Tighter padding: Chrome already insets a toolbar icon, so matching
// the web padding leaves the mark looking shrunken next to every other icon.
for (const size of [16, 32, 48, 128]) {
  await sharp(await square(mark, size, 0.08)).toFile(resolve(EXT, `icon${size}.png`));
}

console.log("icons written to apps/web/public and apps/extension/icons");
