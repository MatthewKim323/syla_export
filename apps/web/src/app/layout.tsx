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

export const metadata: Metadata = {
  title: "Syla — your classes, inside ChatGPT",
  description:
    "Syla connects your real academic life to the AI you already use. Connect your classes once, then talk to ChatGPT or Claude like they already understand your semester.",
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
