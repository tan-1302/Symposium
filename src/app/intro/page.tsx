import type { Metadata } from "next";

import { IntroScreen } from "@/features/entry/components/intro-screen";

export const metadata: Metadata = {
  title: "Introduction",
  description:
    "Replay the Symposium introduction — a space to explore ideas, discover connections and build your own universe of knowledge.",
};

/** Explicitly reopened intro. Enter returns to Home; nothing is forced. */
export default function IntroPage() {
  return <IntroScreen replay />;
}
