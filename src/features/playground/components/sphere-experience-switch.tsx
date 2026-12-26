"use client";

import * as React from "react";
import { Box, Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  setSphere3DNotice,
  setSphereExperience,
  useSphere3DNotice,
  useSphereExperience,
} from "@/features/playground/state/sphere-3d-store";

/**
 * Clearly labelled switch between the reliable existing Sphere and the
 * experimental genuine 3D Sphere. Rendered inside the consolidated Playground
 * Appearance popover (`panel`) so renderer choice no longer occupies permanent
 * canvas space.
 */
export function SphereExperienceSwitch({
  variant = "panel",
  className,
}: {
  variant?: "panel" | "compact";
  className?: string;
}) {
  const [experience] = useSphereExperience();

  if (variant === "compact") {
    return (
      <div
        role="group"
        aria-label="Sphere experience"
        data-testid="sphere-experience-switch"
        className={cn(
          "glass-float pointer-events-auto flex items-center gap-1 rounded-[11px] p-1",
          className,
        )}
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
    );
  }

  return (
    <div
      role="group"
      aria-label="Sphere experience"
      data-testid="sphere-experience-switch"
      className={cn("grid gap-1.5", className)}
    >
      <button
        type="button"
        aria-pressed={experience === "classic"}
        data-testid="sphere-experience-classic"
        onClick={() => setSphereExperience("classic")}
        className={cn(
          "appearance-option w-full",
          experience === "classic" && "is-selected",
        )}
      >
        <span className="min-w-0 flex-1 text-left">Existing Sphere</span>
        {experience === "classic" ? (
          <Check className="size-3.5 shrink-0" aria-hidden="true" />
        ) : null}
      </button>
      <button
        type="button"
        aria-pressed={experience === "three-d"}
        data-testid="sphere-experience-3d"
        onClick={() => setSphereExperience("three-d")}
        className={cn(
          "appearance-option w-full",
          experience === "three-d" && "is-selected",
        )}
      >
        <Box className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
        <span className="min-w-0 flex-1 text-left">
          Experimental 3D Sphere
        </span>
        {experience === "three-d" ? (
          <Check className="size-3.5 shrink-0" aria-hidden="true" />
        ) : null}
      </button>
    </div>
  );
}

/**
 * Fallback notice for the experimental renderer. Shown only while a notice
 * exists (WebGL missing, context loss or render failure) and never as
 * permanent canvas chrome.
 */
export function SphereExperienceNotice() {
  const notice = useSphere3DNotice();
  if (!notice) return null;
  return (
    <p
      role="status"
      data-testid="sphere3d-notice"
      className="playground-context-chip pointer-events-auto flex max-w-[min(360px,calc(100vw-2rem))] flex-wrap items-center justify-end gap-2 px-3 py-1.5 text-caption text-muted-foreground"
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
  );
}
