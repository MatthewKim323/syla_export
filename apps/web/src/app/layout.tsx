import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, Inter, Newsreader } from "next/font/google";
import "./globals.css";
/**
 * KaTeX's own stylesheet.
 *
 * `components/note/Math.tsx` renders equations to KaTeX's HTML on the server,
 * and that HTML is a tree of spans positioned entirely by these rules, without
 * them a fraction renders as its numerator and denominator side by side and an
 * exponent renders inline, which is to say every formula in every lecture note
 * came out wrong. It went unnoticed because nothing generated a note until the
 * engine landed, so the reader had never been pointed at real output.
 *
 * Global rather than per-route: globals.css already styles `.katex` inside
 * `.eq`, so the two halves of that arrangement belong in the same place.
 */
import "katex/dist/katex.min.css";
import { THEME_SCRIPT } from "@/lib/theme";

// Brand fonts, self-hosted by next/font. Hanken Grotesk is the body face.
// Inter handles small uppercase labels and numeric metadata.
const hanken = Hanken_Grotesk({
  variable: "--font-hanken",
  subsets: ["latin"],
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

/**
 * Titles only.
 *
 * One serif against an interface set in a grotesk is the contrast that makes a
 * study note read as a document rather than as a dashboard, which is the whole
 * bar docs/NOTES.md §0 sets. Newsreader carries an optical-size axis, so a
 * 34px page title and a 20px section heading are not the same drawing scaled.
 */
const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  display: "swap",
  style: ["normal", "italic"],
});

/**
 * Absolute base for social images.
 *
 * Without this Next resolves them against localhost, so every link shared out
 * of production would carry an image URL nobody else can load. Read from the
 * Vercel-provided host so a preview deployment advertises itself rather than
 * production.
 */
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL
  ? new URL(process.env.NEXT_PUBLIC_SITE_URL)
  : process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? new URL(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
    : new URL("https://syla-nine.vercel.app");

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: "Syla — your classes, inside ChatGPT",
  description:
    "Syla connects your real academic life to the AI you already use. Connect your classes once, then talk to ChatGPT or Claude like they already understand your semester.",
  // Generated from icon/logo_transparent.png with the source art's soft glow
  // trimmed off. Left in, the glow is most of a 32px favicon and the mark reads
  // as a smudge.
  icons: {
    icon: [
      { url: "/icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-128.png", sizes: "128x128", type: "image/png" },
    ],
    apple: [{ url: "/icon-180.png", sizes: "180x180", type: "image/png" }],
  },
  // No `images` here on purpose. Setting it would override the generated card
  // in `opengraph-image.tsx`, which is what this used to do: it named the
  // 512x512 app icon, so every shared link previewed as a square logo with no
  // words on it. The file convention supplies both the OG and Twitter images.
  openGraph: {
    type: "website",
    title: "Syla — your classes, inside ChatGPT",
    description:
      "Connect your classes once, then talk to ChatGPT or Claude like they already understand your semester.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Syla — your classes, inside ChatGPT",
    description:
      "Connect your classes once, then talk to ChatGPT or Claude like they already understand your semester.",
  },
};

/**
 * Tells the browser both themes are supported, so form controls, scrollbars,
 * and the address bar follow along rather than staying light under a dark page.
 */
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf9f6" },
    { media: "(prefers-color-scheme: dark)", color: "#191817" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${hanken.variable} ${inter.variable} ${newsreader.variable} h-full`}
    >
      <head>
        {/* Applies a saved theme override before the first paint. Without it a
            student who chose dark gets one white frame on every full document
            load, which is worse than not offering the choice. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
