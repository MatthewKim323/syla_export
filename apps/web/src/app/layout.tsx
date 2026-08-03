import type { Metadata } from "next";
import { Hanken_Grotesk, Inter } from "next/font/google";
import "./globals.css";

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
  openGraph: {
    title: "Syla — your classes, inside ChatGPT",
    description:
      "Connect your classes once, then talk to ChatGPT or Claude like they already understand your semester.",
    images: [{ url: "/icon-512.png", width: 512, height: 512, alt: "Syla" }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${hanken.variable} ${inter.variable} h-full`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
