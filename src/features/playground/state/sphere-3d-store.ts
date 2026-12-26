"use client";

import * as React from "react";

export type SphereExperience = "classic" | "three-d";

let experience: SphereExperience = "classic";
let notice: string | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readExperience(): SphereExperience {
  return experience;
}

function readNotice(): string | null {
  return notice;
}

function serverExperience(): SphereExperience {
  return "classic";
}

function serverNotice(): null {
  return null;
}

export function setSphereExperience(next: SphereExperience): void {
  if (experience === next) return;
  experience = next;
  if (next === "classic") notice = null;
  emit();
}

export function setSphere3DNotice(message: string | null): void {
  if (notice === message) return;
  notice = message;
  emit();
}

/**
 * Graceful fallback: whenever the experimental renderer cannot operate, the
 * reliable classic Sphere remains active and the reason is surfaced.
 */
export function fallbackToClassicSphere(reason: string): void {
  experience = "classic";
  notice = reason;
  emit();
}

export function useSphereExperience(): readonly [
  SphereExperience,
  (next: SphereExperience) => void,
] {
  const value = React.useSyncExternalStore(
    subscribe,
    readExperience,
    serverExperience,
  );
  return [value, setSphereExperience] as const;
}

export function useSphere3DNotice(): string | null {
  return React.useSyncExternalStore(subscribe, readNotice, serverNotice);
}
