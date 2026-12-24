import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { Source_Serif_4 } from "next/font/google";

import { siteConfig } from "@/config/site";
import { ThemeProvider } from "@/features/theme/theme-provider";
import {
  DEFAULT_THEME,
  THEMES,
  THEME_STORAGE_KEY,
} from "@/features/theme/theme";

import "./globals.css";

// Self-hosted at build time by next/font (SIL Open Font License); no runtime
// third-party font request is made in the browser.
const editorialSerif = Source_Serif_4({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-source-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: `${siteConfig.name} — ${siteConfig.tagline}`,
    template: `%s · ${siteConfig.name}`,
  },
  description: siteConfig.description,
  applicationName: siteConfig.name,
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: "#000000",
};

/**
 * Applies the persisted theme before first paint. Without this, a Pearl or
 * Sand user would see an Obsidian frame until React hydrated.
 */
const themeInitScript = `(function(){try{var d=document.documentElement;var k=${JSON.stringify(
  THEME_STORAGE_KEY,
)};var v=localStorage.getItem(k);var allowed=${JSON.stringify(
  THEMES.map((theme) => theme.value),
)};if(allowed.indexOf(v)<0){v=${JSON.stringify(
  DEFAULT_THEME,
)};}d.dataset.theme=v;d.style.colorScheme=v==="obsidian"?"dark":"light";}catch(e){}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      data-theme={DEFAULT_THEME}
      className={`${GeistSans.variable} ${GeistMono.variable} ${editorialSerif.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="h-full bg-canvas font-sans text-ui text-foreground antialiased">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}

