import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

/**
 * The social card.
 *
 * Until this existed, `layout.tsx` advertised `/icon-512.png`, a 512x512 app
 * icon, as the Open Graph image, so every link to Syla shared in a group chat,
 * a Discord, or a Reddit thread rendered as a square logo with no words on it.
 * For a product whose distribution plan is students sending each other links
 * (`docs/PRODUCT.md` §38), that is the single most-viewed surface we had not
 * designed.
 *
 * Set in the interface sans rather than the brand serif. Newsreader arrives
 * through `next/font`, which has no stable path on disk to hand to Satori, and
 * the workarounds are a build-time download or a vendored binary. Neither is
 * worth a font swap on one image, so the card carries the brand through the
 * paper ground, the navy, and the wordmark instead.
 */

export const alt = "Syla — your classes, inside ChatGPT";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  // Read off disk rather than fetched over the network: generation must not
  // depend on the deployment being reachable from itself.
  const wordmark = await readFile(
    path.join(process.cwd(), "public", "wordmark-light@2x.png")
  );
  const wordmarkSrc = `data:image/png;base64,${wordmark.toString("base64")}`;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          // Flat, matching the page it advertises. This carried a soft blue
          // field until the aurora came off the site; a card that does not look
          // like the page behind the link is its own small broken promise.
          background: "#FAF9F6",
          padding: "72px 80px",
        }}
      >
        {/* Satori renders this to a raster, so next/image has nothing to do
            here and the no-img-element rule does not apply in this file. */}
        <img src={wordmarkSrc} alt="Syla" height={46} />

        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              fontSize: 76,
              lineHeight: 1.05,
              letterSpacing: "-0.03em",
              color: "#1A1917",
              maxWidth: 920,
            }}
          >
            Your classes, inside the AI you already use.
          </div>
          <div
            style={{
              marginTop: 28,
              fontSize: 27,
              lineHeight: 1.4,
              color: "#55524C",
              maxWidth: 840,
            }}
          >
            Connect Canvas once. ChatGPT and Claude answer from your real lecture slides,
            with the file and page they came from.
          </div>
        </div>

        {/* The citation, which is the whole difference, drawn rather than described. */}
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              border: "1px solid rgba(26,25,23,0.12)",
              background: "#FFFFFF",
              borderRadius: 12,
              padding: "12px 18px",
              fontSize: 21,
              color: "#55524C",
            }}
          >
            <div
              style={{
                width: 9,
                height: 9,
                borderRadius: 999,
                background: "#061A3B",
              }}
            />
            9. Substitution and Income Effects.pdf
            <div style={{ color: "#8B8780", letterSpacing: "0.06em" }}>P13</div>
          </div>
          <div style={{ fontSize: 21, color: "#8B8780" }}>every answer says where it came from</div>
        </div>
      </div>
    ),
    size
  );
}
