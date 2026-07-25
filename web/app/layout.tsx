import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { COPY } from "@/lib/copy";
import { Footer } from "@/components/layout/Footer";
import "./globals.css";

// No AuthProvider/Header here, deliberately — see PublicHeader.tsx's
// comment. The root layout wraps EVERY route including the yearbook and
// projects grids, which must ship zero Firebase client code (§1.2). Pages
// that need auth state render their own header via a nested layout.tsx
// (app/portal, app/admin, app/profile/[id], app/project/[id]) or
// PublicHeader (home, yearbook, projects).

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: COPY.meta.homeTitle,
  description: COPY.meta.homeDescription,
  openGraph: {
    siteName: COPY.site.name,
    title: COPY.meta.homeTitle,
    description: COPY.meta.homeDescription,
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: COPY.meta.homeTitle,
    description: COPY.meta.homeDescription,
  },
  alternates: { canonical: "/" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-zinc-950 text-zinc-100">
        {children}
        <Footer />
      </body>
    </html>
  );
}
