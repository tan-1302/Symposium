import type { Metadata } from "next";

import { PlaygroundCanvas } from "@/features/playground/components/playground-canvas";

export const metadata: Metadata = {
  title: "Playground",
  description: "Explore observations and relationships across dimensions.",
};

export default function PlaygroundPage() {
  return <PlaygroundCanvas />;
}
