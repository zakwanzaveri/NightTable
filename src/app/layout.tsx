import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Noto_Sans_Arabic, Plus_Jakarta_Sans } from "next/font/google";
import Navbar from "@/components/Navbar";
import { LanguageProvider } from "@/lib/i18n";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta",
  subsets: ["latin"],
});

const notoArabic = Noto_Sans_Arabic({
  variable: "--font-noto-arabic",
  subsets: ["arabic", "latin"],
});

export const metadata: Metadata = {
  title: "NightTable | Karachi Midnight Food Rescue Network",
  description:
    "Night-time surplus food safety checks, civic hub routing, and traceable delivery in Karachi.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${plusJakarta.variable} ${notoArabic.variable} h-full antialiased`}>
      <body className="min-h-full bg-slate-50 font-sans text-slate-900">
        <LanguageProvider>
          <Navbar />
          {children}
        </LanguageProvider>
      </body>
    </html>
  );
}
