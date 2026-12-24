import type { Metadata } from "next";
import localFont from "next/font/local";
import { preconnect } from "react-dom";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/components/providers/auth-provider";
import { MotionProvider } from "@/components/providers/motion-provider";
import { API_URL } from "@/lib/api-config";

// The admin panel's typeface, Inter (SIL Open Font License 1.1; see app/fonts/README.md), served by
// next/font from this app: one 48 KB variable file for every weight (the Latin subset), plus a
// 1 KB file of just ₹ cut from the same font. The storefront has its own three faces
// (below). Inter is not preloaded, so a storefront page never downloads it.
const interLatin = localFont({
  src: "./fonts/inter-latin.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  preload: false,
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

/**
 * The storefront's three faces (Emerald Darbar, see DESIGN.md), served by next/font from this
 * app: Playfair Display for headings and prices, Cinzel for tracked capitals (navigation, labels,
 * buttons) and Lato Regular for body text, each cut from Google Fonts' Latin subset (see
 * fonts/README.md). They are declared here, beside Inter, so every face ships in one stylesheet.
 *
 * The rupee sign is outside the Latin subsets, and Lato and Cinzel have none at all: all three
 * take Playfair's ₹, from a 1 KB file cut from its Latin Extended subset.
 *
 * Every file is a request the phone waits on, so the set is kept small (no Lato Bold: prices are
 * set in Playfair 600, and the few bold words use Lato's synthesised weight). None is preloaded:
 * a preload competes with the page's CSS and its first image (measured on the home page:
 * Lighthouse mobile 86 with Lato and Playfair preloaded). Each face swaps in over a fallback whose
 * metrics are matched to it, so the page does not move when it arrives.
 */
const lato = localFont({
  src: './fonts/lato-400-latin.woff2',
  weight: '400',
  style: 'normal',
  display: 'swap',
  preload: false,
  variable: '--font-lato',
});

const playfair = localFont({
  src: [
    { path: './fonts/playfair-latin.woff2', weight: '400 600', style: 'normal' },
    { path: './fonts/playfair-italic-latin.woff2', weight: '400', style: 'italic' },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: 'Times New Roman',
  variable: '--font-playfair',
});

const cinzel = localFont({
  src: './fonts/cinzel-latin.woff2',
  weight: '400 500',
  style: 'normal',
  display: 'swap',
  preload: false,
  adjustFontFallback: 'Times New Roman',
  variable: '--font-cinzel',
});

const playfairRupee = localFont({
  src: './fonts/playfair-rupee.woff2',
  weight: '400 600',
  style: 'normal',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  variable: '--font-playfair-rupee',
});


/** A family, then the rupee file for ₹, then the family's metric-matched fallback. */
function withRupee(family: string, rupee: string): string {
  const [name, ...fallback] = family.split(',').map((part) => part.trim());
  return [name, rupee, ...fallback].join(', ');
}

const rupeeSerif = playfairRupee.style.fontFamily;

/** Class names that define the font variables, for the element that wraps the storefront. */
const storefrontFontClasses = [lato, playfair, cinzel, playfairRupee]
  .map((font) => font.variable)
  .join(' ');

/** The three stacks, as CSS custom properties read by globals.css (--sf-body and so on). */
const storefrontFontStyle = {
  '--sf-body': withRupee(lato.style.fontFamily, rupeeSerif),
  '--sf-display': withRupee(playfair.style.fontFamily, rupeeSerif),
  '--sf-label': withRupee(cinzel.style.fontFamily, rupeeSerif),
} as React.CSSProperties;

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
        style={{ "--font-inter": fontStack, ...storefrontFontStyle } as React.CSSProperties}
        className={`${interLatin.variable} ${interRupee.variable} ${storefrontFontClasses} font-sans antialiased bg-ivory-50 text-charcoal-900 overflow-x-hidden`}
      >
        <AuthProvider>
          <MotionProvider>{children}</MotionProvider>
        </AuthProvider>
        <Toaster />
      </body>
    </html>
  );
}
