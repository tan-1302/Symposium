import { describe, expect, it } from "vitest";

import {
  DEFAULT_THEME,
  THEMES,
  isThemeName,
  parseStoredTheme,
  themeMeta,
} from "@/features/theme/theme";

describe("theme registry", () => {
  it("defines Obsidian as the default pure-black dark theme", () => {
    expect(DEFAULT_THEME).toBe("obsidian");
    expect(themeMeta("obsidian").scheme).toBe("dark");
    expect(themeMeta("obsidian").label).toBe("Obsidian");
  });

  it("defines three selectable themes with unique values", () => {
    const values = THEMES.map((theme) => theme.value);
    expect(values).toEqual(["obsidian", "pearl", "sand"]);
    expect(new Set(values).size).toBe(3);
    expect(themeMeta("pearl").scheme).toBe("light");
    expect(themeMeta("sand").scheme).toBe("light");
    expect(themeMeta("pearl").label).toBe("Pearl");
    expect(themeMeta("sand").label).toBe("Sand");
  });

  it("parses persisted values defensively", () => {
    expect(parseStoredTheme("pearl")).toBe("pearl");
    expect(parseStoredTheme("sand")).toBe("sand");
    expect(parseStoredTheme("obsidian")).toBe("obsidian");
    expect(parseStoredTheme("midnight")).toBe(DEFAULT_THEME);
    expect(parseStoredTheme(null)).toBe(DEFAULT_THEME);
    expect(parseStoredTheme("")).toBe(DEFAULT_THEME);
  });

  it("validates theme names", () => {
    expect(isThemeName("pearl")).toBe(true);
    expect(isThemeName("neon")).toBe(false);
    expect(isThemeName(null)).toBe(false);
    expect(isThemeName(42)).toBe(false);
  });

  it("falls back to the default metadata for unknown values", () => {
    expect(themeMeta("unknown" as never).value).toBe("obsidian");
  });
});
