import type { Metadata } from "next";
import localFont from "next/font/local";
import { preconnect } from "react-dom";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/components/providers/auth-provider";
import { MotionProvider } from "@/components/providers/motion-provider";
import { API_URL } from "@/lib/api-config";

// The site's one typeface, Inter (SIL Open Font License 1.1; see app/fonts/README.md), served by
// next/font from this app. It is a variable font: one 48 KB file covers every weight the pages
// use (the Latin subset). The rupee sign is outside that subset: with the Google Fonts setup the
// browser fetched the whole 83 KB Latin Extended file for that one glyph on every priced page.
// Here it comes from a 1 KB file of just ₹, cut from the same font, so it looks the same.
// Manrope, DM Sans, Playfair Display and Cormorant were also loaded and preloaded, but no style
// used them (Tailwind 4 reads the theme from globals.css, where only --font-inter is mapped).
const interLatin = localFont({
  src: "./fonts/inter-latin.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-inter-latin",
});

const interRupee = localFont({
  src: "./fonts/inter-rupee.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  variable: "--font-inter-rupee",
});

// Inter, then the rupee file for ₹, then Inter's metric-matched fallback while it loads
const [interFamily, ...interFallback] = interLatin.style.fontFamily.split(",").map((name) => name.trim());
const fontStack = [interFamily, interRupee.style.fontFamily, ...interFallback].join(", ");

export const metadata: Metadata = {
  title: "Vasukriti Jewels",
  description: "Crafted to adorn your timeless elegance. Handcrafted jewellery inspired by tradition, designed for today.",
  icons: {
    icon: '/favicon.png',
    apple: '/favicon.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The browser calls the API as soon as a page has loaded (store settings, the signed-in
  // session, a product's current stock): open that connection while the page is still loading.
  // Credentialed, as the API client sends cookies
  preconnect(new URL(API_URL).origin, { crossOrigin: "use-credentials" });

  return (
    <html lang="en" className="motion-safe:scroll-smooth overflow-x-hidden">
      <body
        style={{ "--font-inter": fontStack } as React.CSSProperties}
        className={`${interLatin.variable} ${interRupee.variable} font-sans antialiased bg-ivory-50 text-charcoal-900 overflow-x-hidden`}
      >
        <AuthProvider>
          <MotionProvider>{children}</MotionProvider>
        </AuthProvider>
        <Toaster />
      </body>
    </html>
  );
}
