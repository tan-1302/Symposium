import { describe, expect, it } from "vitest";

import {
  HOME_PATH,
  INTRO_COOKIE,
  INTRO_REPLAY_PATH,
  INTRO_STORAGE_KEY,
  PLAYGROUND_PATH,
  buildIntroSeenCookie,
  parseIntroSeen,
} from "@/features/entry/entry-state";

describe("entry flow state helpers", () => {
  it("keeps stable routes for intro, home and playground", () => {
    expect(HOME_PATH).toBe("/home");
    expect(INTRO_REPLAY_PATH).toBe("/intro");
    expect(PLAYGROUND_PATH).toBe("/playground");
  });

  it("parses the intro cookie strictly", () => {
    expect(parseIntroSeen("1")).toBe(true);
    expect(parseIntroSeen("0")).toBe(false);
    expect(parseIntroSeen("")).toBe(false);
    expect(parseIntroSeen(null)).toBe(false);
    expect(parseIntroSeen(undefined)).toBe(false);
  });

  it("builds a persistent, path-scoped cookie", () => {
    const cookie = buildIntroSeenCookie();
    expect(cookie).toContain(`${INTRO_COOKIE}=1`);
    expect(cookie).toContain("path=/");
    expect(cookie).toContain("samesite=lax");
    expect(INTRO_STORAGE_KEY).toBe("symposium.intro.seen");
  });
});
