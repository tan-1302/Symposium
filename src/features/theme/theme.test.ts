import { describe, expect, it } from "vitest";

import {
  DEFAULT_THEME,
  THEMES,
  THEME_VALUES,
  isThemeName,
  parseStoredTheme,
  themeMeta,
  themeScheme,
} from "@/features/theme/theme";

describe("theme registry", () => {
  it("defines Obsidian as the default pure-black dark theme", () => {
    expect(DEFAULT_THEME).toBe("obsidian");
    expect(themeMeta("obsidian").scheme).toBe("dark");
    expect(themeMeta("obsidian").label).toBe("Obsidian");
  });

  it("defines nine selectable themes with unique values", () => {
    const values = THEMES.map((theme) => theme.value);
    expect(values).toEqual([
      "obsidian",
      "pearl",
      "sand",
      "ember",
      "glacier",
      "oxford",
      "rose",
      "abyss",
      "saffron",
    ]);
    expect(new Set(values).size).toBe(9);
    expect(THEME_VALUES).toEqual(values);
    expect(themeMeta("pearl").scheme).toBe("light");
    expect(themeMeta("sand").scheme).toBe("light");
    expect(themeMeta("pearl").label).toBe("Pearl");
    expect(themeMeta("sand").label).toBe("Sand");
  });

  it("assigns the intended colour scheme and identity to every theme", () => {
    expect(themeScheme("obsidian")).toBe("dark");
    expect(themeScheme("ember")).toBe("dark");
    expect(themeScheme("oxford")).toBe("dark");
    expect(themeScheme("abyss")).toBe("dark");
    expect(themeScheme("pearl")).toBe("light");
    expect(themeScheme("sand")).toBe("light");
    expect(themeScheme("glacier")).toBe("light");
    expect(themeScheme("rose")).toBe("light");
    expect(themeScheme("saffron")).toBe("light");
    for (const theme of THEMES) {
      expect(theme.description.length).toBeGreaterThan(20);
      expect(theme.identity.length).toBeGreaterThan(4);
      expect(theme.preview.canvas).toMatch(/^#[0-9A-F]{6}$/i);
      expect(theme.preview.accent).toMatch(/^#[0-9A-F]{6}$/i);
    }
  });

  it("preserves the accepted monochromatic / tonal starting canvases", () => {
    expect(themeMeta("obsidian").preview.canvas).toBe("#000000");
    expect(themeMeta("pearl").preview.canvas).toBe("#FFFFFF");
    expect(themeMeta("sand").preview.canvas).toBe("#E5D3B8");
    expect(themeMeta("ember").preview.accent).toBe("#FF681C");
    expect(themeMeta("glacier").preview.accent).toBe("#236C9B");
    expect(themeMeta("oxford").preview.accent).toBe("#CBA56E");
    expect(themeMeta("rose").preview.accent).toBe("#96394F");
    expect(themeMeta("abyss").preview.accent).toBe("#46C7BC");
    expect(themeMeta("saffron").preview.accent).toBe("#CF8A16");
  });

  it("parses persisted values defensively", () => {
    expect(parseStoredTheme("pearl")).toBe("pearl");
    expect(parseStoredTheme("sand")).toBe("sand");
    expect(parseStoredTheme("obsidian")).toBe("obsidian");
    expect(parseStoredTheme("ember")).toBe("ember");
    expect(parseStoredTheme("glacier")).toBe("glacier");
    expect(parseStoredTheme("oxford")).toBe("oxford");
    expect(parseStoredTheme("rose")).toBe("rose");
    expect(parseStoredTheme("abyss")).toBe("abyss");
    expect(parseStoredTheme("saffron")).toBe("saffron");
    expect(parseStoredTheme("midnight")).toBe(DEFAULT_THEME);
    expect(parseStoredTheme(null)).toBe(DEFAULT_THEME);
    expect(parseStoredTheme("")).toBe(DEFAULT_THEME);
  });

  it("validates theme names", () => {
    expect(isThemeName("pearl")).toBe(true);
    expect(isThemeName("ember")).toBe(true);
    expect(isThemeName("neon")).toBe(false);
    expect(isThemeName(null)).toBe(false);
    expect(isThemeName(42)).toBe(false);
  });

  it("falls back to the default metadata for unknown values", () => {
    expect(themeMeta("unknown" as never).value).toBe("obsidian");
  });
});
