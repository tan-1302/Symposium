/**
 * Theme metadata and storage helpers shared by the provider, the accessible
 * selector and tests. Kept free of React and DOM globals at module scope so it
 * can be unit-tested in the node environment.
 */
export const THEMES = [
  {
    value: "obsidian",
    label: "Obsidian Glass",
    shortLabel: "Obsidian",
    description:
      "Near-black graphite canvas with translucent charcoal panels, silver borders and high-contrast white typography.",
    scheme: "dark",
  },
  {
    value: "pearl",
    label: "Pearl Glass",
    shortLabel: "Pearl",
    description:
      "Soft cool-white canvas with pearl panels, silver-grey borders and charcoal typography.",
    scheme: "light",
  },
  {
    value: "sand",
    label: "Sand Glass",
    shortLabel: "Sand",
    description:
      "Warm sand and ivory canvas with cream panels, champagne borders and warm-brown typography.",
    scheme: "light",
  },
] as const;

export type ThemeName = (typeof THEMES)[number]["value"];
export type ThemeMeta = (typeof THEMES)[number];

export const THEME_STORAGE_KEY = "symposium.theme.v1";
export const DEFAULT_THEME: ThemeName = "obsidian";

export function isThemeName(value: unknown): value is ThemeName {
  return THEMES.some((theme) => theme.value === value);
}

export function parseStoredTheme(raw: string | null): ThemeName {
  return isThemeName(raw) ? raw : DEFAULT_THEME;
}

export function themeMeta(name: ThemeName): ThemeMeta {
  return THEMES.find((theme) => theme.value === name) ?? THEMES[0];
}

/**
 * Applies the theme to the document root. The inline pre-paint script in
 * `layout.tsx` performs the same write before first paint; this helper keeps
 * runtime switches and hydration consistent with it.
 */
export function applyThemeToDocument(
  name: ThemeName,
  root: HTMLElement | null = typeof document === "undefined"
    ? null
    : document.documentElement,
) {
  if (!root) return;
  root.dataset.theme = name;
  root.style.colorScheme = themeMeta(name).scheme;
}
