/**
 * Theme metadata and storage helpers shared by the provider, the accessible
 * selector and tests. Kept free of React and DOM globals at module scope so it
 * can be unit-tested in the node environment.
 *
 * Nine fully designed selectable themes. Obsidian, Pearl and Sand preserve
 * their accepted monochromatic / tonal identities; Ember, Glacier, Oxford,
 * Rosé, Abyss and Saffron add restrained, intentional accents. Persistence
 * stays local to this device (`symposium.theme.v1`); the accepted backend
 * account settings contract does not yet persist an appearance value.
 */
export const THEMES = [
  {
    value: "obsidian",
    label: "Obsidian",
    shortLabel: "Obsidian",
    description:
      "Pure black, white and silver. A quiet observatory after dark with layered charcoal surfaces.",
    identity: "Black · white · silver",
    scheme: "dark",
    preview: {
      canvas: "#000000",
      surface: "#101010",
      raised: "#1C1C1C",
      ink: "#F5F5F5",
      muted: "#A8A8A8",
      accent: "#E8E8E8",
    },
  },
  {
    value: "pearl",
    label: "Pearl",
    shortLabel: "Pearl",
    description:
      "Pure white, black and platinum. Crisp gallery light for long reading sessions.",
    identity: "White · black · platinum",
    scheme: "light",
    preview: {
      canvas: "#FFFFFF",
      surface: "#F7F7F7",
      raised: "#FFFFFF",
      ink: "#181818",
      muted: "#666666",
      accent: "#111111",
    },
  },
  {
    value: "sand",
    label: "Sand",
    shortLabel: "Sand",
    description:
      "Beige, ivory and espresso. A warm archival desk for manuscripts and marginalia.",
    identity: "Beige · ivory · espresso",
    scheme: "light",
    preview: {
      canvas: "#E5D3B8",
      surface: "#F5E8D5",
      raised: "#FFF5E5",
      ink: "#38291D",
      muted: "#705B43",
      accent: "#38291D",
    },
  },
  {
    value: "ember",
    label: "Ember",
    shortLabel: "Ember",
    description:
      "A black precision workstation warmed by restrained burnt-orange signals on active paths only.",
    identity: "Black · charcoal · burnt orange",
    scheme: "dark",
    preview: {
      canvas: "#080808",
      surface: "#191919",
      raised: "#242424",
      ink: "#ECECEC",
      muted: "#999999",
      accent: "#FF7835",
    },
  },
  {
    value: "glacier",
    label: "Glacier",
    shortLabel: "Glacier",
    description:
      "Ice white and deep ocean blue. Crystalline clarity for scientific instruments and calm focus.",
    identity: "Ice white · ocean blue",
    scheme: "light",
    preview: {
      canvas: "#F3F7F9",
      surface: "#E1EBF0",
      raised: "#FFFFFF",
      ink: "#172B3A",
      muted: "#4E6676",
      accent: "#236C9B",
    },
  },
  {
    value: "oxford",
    label: "Oxford",
    shortLabel: "Oxford",
    description:
      "Deep navy, warm ivory and restrained brass. The atmosphere of a historic research library.",
    identity: "Deep navy · ivory · brass",
    scheme: "dark",
    preview: {
      canvas: "#101C30",
      surface: "#1B2B42",
      raised: "#25364D",
      ink: "#F3E8D2",
      muted: "#9CAABB",
      accent: "#CBA56E",
    },
  },
  {
    value: "rose",
    label: "Rosé",
    shortLabel: "Rosé",
    description:
      "Warm porcelain and deep burgundy. An artistic intellectual journal with restrained editorial accents.",
    identity: "Porcelain · burgundy",
    scheme: "light",
    preview: {
      canvas: "#FCF6F2",
      surface: "#F0E1DF",
      raised: "#FFFDFC",
      ink: "#40232B",
      muted: "#7A585F",
      accent: "#96394F",
    },
  },
  {
    value: "abyss",
    label: "Abyss",
    shortLabel: "Abyss",
    description:
      "Near-black petroleum tones with subtle teal. Deep-ocean exploration and quiet technological precision.",
    identity: "Petroleum black · teal",
    scheme: "dark",
    preview: {
      canvas: "#080F12",
      surface: "#152125",
      raised: "#203035",
      ink: "#E5F1EF",
      muted: "#819E9C",
      accent: "#46C7BC",
    },
  },
  {
    value: "saffron",
    label: "Saffron",
    shortLabel: "Saffron",
    description:
      "Warm cream, dark ink and restrained golden yellow. Timeless manuscripts under natural light.",
    identity: "Cream · ink · golden yellow",
    scheme: "light",
    preview: {
      canvas: "#F8F3E7",
      surface: "#ECE5D5",
      raised: "#FFFCF3",
      ink: "#25251F",
      muted: "#635F54",
      accent: "#CF8A16",
    },
  },
] as const;

export type ThemeName = (typeof THEMES)[number]["value"];
export type ThemeMeta = (typeof THEMES)[number];

export const THEME_STORAGE_KEY = "symposium.theme.v1";
export const DEFAULT_THEME: ThemeName = "obsidian";

/** Theme values in declaration order — useful for deterministic UI grids. */
export const THEME_VALUES: readonly ThemeName[] = THEMES.map(
  (theme) => theme.value,
);

export function isThemeName(value: unknown): value is ThemeName {
  return THEMES.some((theme) => theme.value === value);
}

export function parseStoredTheme(raw: string | null): ThemeName {
  return isThemeName(raw) ? raw : DEFAULT_THEME;
}

export function themeMeta(name: ThemeName): ThemeMeta {
  return THEMES.find((theme) => theme.value === name) ?? THEMES[0];
}

export function themeScheme(name: ThemeName): "dark" | "light" {
  return themeMeta(name).scheme;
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
