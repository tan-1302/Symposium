import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { IntroScreen } from "@/features/entry/components/intro-screen";
import {
  HOME_PATH,
  INTRO_COOKIE,
  parseIntroSeen,
} from "@/features/entry/entry-state";

export const metadata: Metadata = {
  title: "Welcome",
  description:
    "Symposium — Learning Across Dimensions. A private space to explore ideas, discover connections and build your own universe of knowledge.",
};

// The entry route must read the intro cookie before choosing Intro vs Home;
// allow a blocking render for this single route instead of prerendering it.
export const instant = false;

/**
 * Entry route. First visits render the cinematic Intro; returning visitors are
 * redirected to Home on the server before any paint (no intro flash).
 */
export default async function RootPage() {
  const store = await cookies();
  if (parseIntroSeen(store.get(INTRO_COOKIE)?.value)) {
    redirect(HOME_PATH);
  }
  return <IntroScreen />;
}

