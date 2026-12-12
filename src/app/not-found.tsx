import Link from "next/link";

import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-6">
      <div className="w-full max-w-sm">
        <p className="label-mono text-subtle-foreground">Error 404</p>
        <h1 className="mt-2 text-[22px] leading-tight font-medium tracking-[-0.02em] text-foreground">
          Route not found
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
          This surface does not exist in the workstation. Return to the
          Playground to continue.
        </p>
        <Button asChild variant="secondary" size="sm" className="mt-6">
          <Link href="/playground">Back to Playground</Link>
        </Button>
      </div>
    </div>
  );
}
