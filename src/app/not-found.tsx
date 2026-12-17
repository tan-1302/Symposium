import Link from "next/link";

import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-6">
      <div className="glass-inset w-full max-w-md rounded-2xl px-8 py-9">
        <p className="label-mono text-subtle-foreground">Error 404</p>
        <h1 className="mt-3 text-display leading-tight font-semibold tracking-[-0.025em] text-foreground">
          Route not found
        </h1>
        <p className="mt-3 text-ui-lg leading-relaxed text-muted-foreground">
          This surface does not exist in the workstation. Return to the
          Playground to continue.
        </p>
        <Button asChild variant="secondary" size="sm" className="mt-7">
          <Link href="/playground">Back to Playground</Link>
        </Button>
      </div>
    </div>
  );
}
