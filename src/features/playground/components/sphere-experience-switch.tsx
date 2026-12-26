"use client";

import * as React from "react";
import { Box } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  setSphere3DNotice,
  setSphereExperience,
  useSphere3DNotice,
  useSphereExperience,
} from "@/features/playground/state/sphere-3d-store";

/**
 * Clearly labelled switch between the reliable existing Sphere and the
 * experimental genuine 3D Sphere, plus the graceful fallback notice.
 */
export function SphereExperienceSwitch() {
  const [experience] = useSphereExperience();
  const notice = useSphere3DNotice();

  return (
    <div className="flex flex-col items-end gap-2">
      <div
        role="group"
        aria-label="Sphere experience"
        data-testid="sphere-experience-switch"
        className="glass-float pointer-events-auto flex items-center gap-1 rounded-[11px] p-1"
      >
        <Button
          type="button"
          size="sm"
          variant={experience === "classic" ? "default" : "ghost"}
          aria-pressed={experience === "classic"}
          className="h-9 gap-1.5 px-3"
          data-testid="sphere-experience-classic"
          onClick={() => setSphereExperience("classic")}
        >
          Existing Sphere
        </Button>
        <Button
          type="button"
          size="sm"
          variant={experience === "three-d" ? "default" : "ghost"}
          aria-pressed={experience === "three-d"}
          className="h-9 gap-1.5 px-3"
          data-testid="sphere-experience-3d"
          onClick={() => setSphereExperience("three-d")}
        >
          <Box className="size-4" strokeWidth={1.8} aria-hidden="true" />
          Experimental 3D Sphere
        </Button>
      </div>
      {notice ? (
        <p
          role="status"
          data-testid="sphere3d-notice"
          className="glass-float pointer-events-auto flex max-w-[360px] flex-wrap items-center justify-end gap-2 rounded-[10px] px-3 py-2 text-caption text-muted-foreground"
        >
          <span className="min-w-0">{notice}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 px-2"
            onClick={() => setSphere3DNotice(null)}
          >
            Dismiss
          </Button>
        </p>
      ) : null}
    </div>
  );
}
