/**
 * Entry-flow persistence. A first-party cookie lets the server decide whether
 * `/` should render the cinematic intro or redirect to Home before any paint;
 * localStorage mirrors the state for cookie-restricted browsers and tests.
 */
export const INTRO_COOKIE = "symposium_intro_seen";
export const INTRO_STORAGE_KEY = "symposium.intro.seen";
export const HOME_PATH = "/home";
export const PLAYGROUND_PATH = "/playground";
export const INTRO_REPLAY_PATH = "/intro";

export function parseIntroSeen(value: string | null | undefined): boolean {
  return value === "1";
}

export function buildIntroSeenCookie(maxAgeSeconds = 60 * 60 * 24 * 365) {
  return `${INTRO_COOKIE}=1; path=/; max-age=${maxAgeSeconds}; samesite=lax`;
}

/** Client-only: marks the intro as seen in both cookie and local storage. */
export function markIntroSeenClient() {
  try {
    document.cookie = buildIntroSeenCookie();
  } catch {
    // Cookies may be disabled; localStorage below remains the fallback.
  }
  try {
    window.localStorage.setItem(INTRO_STORAGE_KEY, "1");
  } catch {
    // Storage can be unavailable in private modes.
  }
}

export function hasSeenIntroLocally(): boolean {
  try {
    return window.localStorage.getItem(INTRO_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}
