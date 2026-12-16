import type { Metadata } from "next";

import { HomeScreen } from "@/features/home/components/home-screen";

export const metadata: Metadata = {
  title: "Home",
  description:
    "Your private research workspace overview: continue to the Playground, capture new knowledge and follow connected ideas.",
};

export default function HomePage() {
  return <HomeScreen />;
}
