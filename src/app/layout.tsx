import type { Metadata, Viewport } from "next";
import { Fraunces, IBM_Plex_Mono } from "next/font/google";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";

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
// - Fraunces: expressive editorial serif for titles and reading.
// - IBM Plex Mono: scientific monospaced metadata, identifiers and numerics.
// - Geist Sans: locally bundled contemporary interface sans (npm package).
const editorialSerif = Fraunces({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-fraunces",
  display: "swap",
});

const scientificMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal"],
  variable: "--font-plex-mono",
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
 * Sand user would see an Obsidian frame until React hydrated. The scheme map
 * is derived from the theme registry so newly added dark/light themes never
 * flash the wrong colour scheme.
 */
const themeInitScript = `(function(){try{var d=document.documentElement;var k=${JSON.stringify(
  THEME_STORAGE_KEY,
)};var v=localStorage.getItem(k);var allowed=${JSON.stringify(
  THEMES.map((theme) => theme.value),
)};var schemes=${JSON.stringify(
  Object.fromEntries(THEMES.map((theme) => [theme.value, theme.scheme])),
)};if(allowed.indexOf(v)<0){v=${JSON.stringify(
  DEFAULT_THEME,
)};}d.dataset.theme=v;d.style.colorScheme=schemes[v]||"dark";}catch(e){}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      data-theme={DEFAULT_THEME}
      className={`${GeistSans.variable} ${GeistMono.variable} ${editorialSerif.variable} ${scientificMono.variable}`}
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
