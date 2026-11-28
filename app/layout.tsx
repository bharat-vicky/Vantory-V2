import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { ContactSupportButton } from "@/components/support/ContactSupportButton";
import SmoothScroll from "@/components/providers/SmoothScroll";

const outfit = localFont({
  src: "./fonts/outfit-latin-variable.woff2",
  variable: "--font-outfit",
  weight: "400 900",
  display: "swap",
});

const inter = localFont({
  src: "./fonts/inter-latin-variable.woff2",
  variable: "--font-inter",
  weight: "400 900",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin-variable.woff2",
  weight: "100 800",
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Vantory — Career Advantage + Career Direction",
  description:
    "Production-grade career platform for candidates to build ATS resumes, evaluate scores, practice AI mock interviews, and land top tech jobs with Vantory.",
  icons: {
    icon: "/favicon.ico",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full bg-white">
      <head>
      </head>
      <body className={`${outfit.variable} ${inter.variable} ${jetbrainsMono.variable} min-h-full font-sans antialiased text-neutral-950 bg-white`}>
        <SmoothScroll>
          {children}
          <ContactSupportButton />
        </SmoothScroll>
      </body>
    </html>
  );
}
