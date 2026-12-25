"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpen, Compass, Network } from "lucide-react";

import { ScrollReveal } from "@/components/motion/scroll-reveal";
import { useParallax } from "@/components/motion/use-parallax";
import { Button } from "@/components/ui/button";
import { KnowledgeSphere } from "@/features/entry/components/knowledge-sphere";
import {
  HOME_PATH,
  hasSeenIntroLocally,
  markIntroSeenClient,
} from "@/features/entry/entry-state";
import { BrandMark } from "@/features/shell/components/brand-mark";
import { ThemeSwitcher } from "@/features/theme/theme-switcher";

const PILLARS = [
  {
    icon: Compass,
    title: "Observe",
    kicker: "Chapter 01",
    copy: "Capture formal observations and private self-observations without forcing a taxonomy or an algorithm on your thinking.",
  },
  {
    icon: Network,
    title: "Connect",
    kicker: "Chapter 02",
    copy: "Trace connections and personal strings across dimensions. Explore the graph, follow trails and keep the original context intact.",
  },
  {
    icon: BookOpen,
    title: "Research",
    kicker: "Chapter 03",
    copy: "Build a long-form private research practice around every observation and relationship — at your own pace, with your own words.",
  },
] as const;

const FIELD_MARKS = [
  { label: "Observe", value: "Capture the phenomenon" },
  { label: "Connect", value: "Trace the relationship" },
  { label: "Research", value: "Follow the inquiry" },
] as const;

interface IntroScreenProps {
  /** Replay mode is opened explicitly from `/intro` and never auto-redirects. */
  replay?: boolean;
}

/**
 * Cinematic entry screen. Shown on the first visit to `/` (server-checked
 * cookie) and whenever `/intro` is opened explicitly. Entry is immediate and
 * skippable — nothing waits for the animation to finish.
 */
export function IntroScreen({ replay = false }: IntroScreenProps) {
  const router = useRouter();
  const parallaxRef = useParallax<HTMLDivElement>({ strength: 0.055, max: 44 });
  const [leaving, setLeaving] = React.useState(false);

  React.useEffect(() => {
    if (replay) return;
    if (!hasSeenIntroLocally()) return;
    markIntroSeenClient();
    router.replace(HOME_PATH);
  }, [replay, router]);

  const enterSymposium = React.useCallback(() => {
    if (leaving) return;
    markIntroSeenClient();
    setLeaving(true);
    router.push(HOME_PATH);
  }, [leaving, router]);

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") enterSymposium();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enterSymposium]);

  return (
    <div className="relative min-h-dvh overflow-x-hidden bg-canvas text-foreground">
      <div aria-hidden="true" className="atmosphere-field" />
      <div aria-hidden="true" className="atmosphere-orbits opacity-60" />

      <header className="relative z-20 mx-auto flex w-full max-w-[1440px] items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <Link
          href={HOME_PATH}
          className="group flex items-center gap-3 rounded-[11px] outline-none focus-ring"
          aria-label="Symposium Home"
        >
          <BrandMark className="size-10 rounded-[10px]" />
          <span className="flex flex-col">
            <span className="font-serif text-[1.25rem] leading-none font-semibold tracking-[-0.028em] text-foreground">
              Symposium
            </span>
            <span className="mt-1.5 font-mono text-[8.5px] leading-none tracking-[0.15em] text-subtle-foreground uppercase">
              Learning Across Dimensions
            </span>
          </span>
        </Link>

        <nav aria-label="Account access" className="flex items-center gap-1.5 sm:gap-2">
          <ThemeSwitcher
            variant="segmented"
            className="hidden w-[282px] xl:grid"
          />
          <Link
            href="/login"
            className="button-secondary hidden h-10 items-center rounded-[9px] px-4 text-ui-sm font-medium text-foreground focus-ring sm:inline-flex"
          >
            Sign in
          </Link>
          <Link
            href="/register"
            className="button-ghost hidden h-10 items-center rounded-[9px] px-3.5 text-ui-sm font-medium focus-ring lg:inline-flex"
          >
            Create account
          </Link>
          <Button
            variant="outline"
            size="sm"
            onClick={enterSymposium}
            className="hidden h-10 px-4 text-ui-sm sm:inline-flex"
          >
            Skip intro
          </Button>
        </nav>
      </header>

      <section className="relative mx-auto grid min-h-[calc(100dvh-112px)] w-full max-w-[1440px] items-center gap-10 px-5 pt-4 pb-16 sm:px-8 lg:grid-cols-[1.08fr_0.92fr] lg:gap-8 lg:pb-24">
        <div className="relative z-10 flex flex-col items-center text-center lg:items-start lg:text-left">
          <p
            className="intro-rise chapter-overline"
            style={{ "--intro-delay": "40ms" } as React.CSSProperties}
          >
            Vol. I · A private intellectual library
          </p>
          <h1
            className="intro-mark mt-5 font-serif text-[clamp(3rem,8.6vw,7rem)] leading-[0.9] font-semibold tracking-[-0.045em] text-foreground"
            style={{ "--intro-delay": "120ms" } as React.CSSProperties}
          >
            SYMPOSIUM
          </h1>
          <div
            className="intro-rise mt-6 flex items-center gap-3"
            style={{ "--intro-delay": "210ms" } as React.CSSProperties}
          >
            <span aria-hidden="true" className="hidden h-px w-12 bg-[var(--accent)] sm:block" />
            <p className="font-serif text-[clamp(1.35rem,2.6vw,1.95rem)] leading-tight font-medium tracking-[-0.02em] text-foreground">
              Learning <span className="editorial-italic text-[var(--accent-ink)]">Across</span> Dimensions
            </p>
          </div>
          <p
            className="intro-rise mt-5 max-w-[38rem] font-serif text-[clamp(1.08rem,1.8vw,1.32rem)] leading-[1.68] text-muted-foreground"
            style={{ "--intro-delay": "300ms" } as React.CSSProperties}
          >
            A space to explore ideas, discover connections and build your own
            universe of knowledge. Observe deeply. Question freely. Connect
            endlessly.
          </p>
          <div
            className="intro-rise mt-9 flex w-full flex-col items-stretch gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center"
            style={{ "--intro-delay": "420ms" } as React.CSSProperties}
          >
            <Button
              size="lg"
              className="h-[50px] gap-2.5 px-7 text-ui"
              onClick={enterSymposium}
              disabled={leaving}
            >
              Enter Symposium
              <ArrowRight
                className="size-5"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            </Button>
            <Link
              href="/login"
              className="button-secondary inline-flex h-[50px] items-center justify-center rounded-[10px] px-6 text-ui font-medium text-foreground focus-ring"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="button-ghost inline-flex h-[50px] items-center justify-center rounded-[10px] px-5 text-ui font-medium focus-ring sm:hidden"
            >
              Create account
            </Link>
            <Button
              variant="ghost"
              size="lg"
              className="h-[50px] px-5 text-ui sm:hidden"
              onClick={enterSymposium}
            >
              Skip intro
            </Button>
          </div>
          <p
            className="intro-rise mt-7 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-mono text-[10px] tracking-[0.12em] text-subtle-foreground uppercase lg:justify-start"
            style={{ "--intro-delay": "520ms" } as React.CSSProperties}
          >
            <span>Private workspace</span>
            <span aria-hidden="true" className="text-hairline-strong">·</span>
            <span>Local demo data</span>
            <span aria-hidden="true" className="text-hairline-strong">·</span>
            <span>Your thinking stays yours</span>
          </p>
        </div>

        <div
          ref={parallaxRef}
          className="pointer-events-none relative z-0 mx-auto flex w-full max-w-[560px] items-center justify-center lg:justify-end"
        >
          <div className="relative flex aspect-square w-full items-center justify-center">
            <div
              aria-hidden="true"
              className="absolute inset-[8%] rounded-full border border-[var(--atmosphere-orbit)]"
            />
            <div
              aria-hidden="true"
              className="absolute inset-[20%] rounded-full border border-dashed border-[var(--atmosphere-orbit)]"
            />
            <div
              aria-hidden="true"
              className="absolute top-1/2 left-0 h-px w-10 bg-[var(--atmosphere-orbit)]"
            />
            <div
              aria-hidden="true"
              className="absolute top-1/2 right-0 h-px w-10 bg-[var(--atmosphere-orbit)]"
            />
            <div
              aria-hidden="true"
              className="absolute top-0 left-1/2 h-10 w-px bg-[var(--atmosphere-orbit)]"
            />
            <div
              aria-hidden="true"
              className="absolute bottom-0 left-1/2 h-10 w-px bg-[var(--atmosphere-orbit)]"
            />
            <KnowledgeSphere
              decorative
              className="relative h-[min(70vw,320px)] w-[min(70vw,320px)] opacity-90 sm:h-[420px] sm:w-[420px] lg:h-[min(42vw,560px)] lg:w-[min(42vw,560px)]"
            />
            <div className="glass-panel absolute -right-1 bottom-4 hidden w-[220px] flex-col gap-2.5 rounded-[12px] p-3.5 sm:flex lg:right-2">
              <p className="label-mono text-subtle-foreground">
                Field instrument
              </p>
              {FIELD_MARKS.map((mark) => (
                <div
                  key={mark.label}
                  className="flex items-baseline justify-between gap-3 border-b border-hairline pb-1.5 last:border-b-0 last:pb-0"
                >
                  <span className="font-serif text-ui-sm font-medium text-foreground">
                    {mark.label}
                  </span>
                  <span className="text-right text-[11px] leading-tight text-muted-foreground">
                    {mark.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="relative z-10 mx-auto w-full max-w-[1280px] px-5 pb-24 sm:px-8">
        <ScrollReveal>
          <div className="border-t border-hairline pt-10 sm:pt-14">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl">
                <p className="chapter-overline">
                  A research studio for connected thought
                </p>
                <h2 className="mt-4 font-serif text-[clamp(1.95rem,3.6vw,2.8rem)] leading-[1.08] font-medium tracking-[-0.028em] text-foreground">
                  Think in observations, relationships and{" "}
                  <span className="editorial-italic text-[var(--accent-ink)]">
                    long-form research.
                  </span>
                </h2>
              </div>
              <Link
                href="/login"
                className="button-secondary inline-flex h-11 w-fit items-center gap-2 rounded-[10px] px-4 text-ui-sm font-medium text-foreground focus-ring"
              >
                Sign in to your library
                <ArrowRight className="size-4" strokeWidth={1.8} aria-hidden="true" />
              </Link>
            </div>
            <div className="mt-10 grid gap-10 border-t border-hairline pt-8 md:grid-cols-3 md:gap-12">
              {PILLARS.map((pillar, index) => (
                <ScrollReveal key={pillar.title} delay={index * 110}>
                  <div className="relative flex h-full flex-col">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex size-10 items-center justify-center rounded-[10px] border border-hairline-strong bg-surface text-foreground">
                        <pillar.icon
                          className="size-[18px] text-[var(--accent-ink)]"
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                      </span>
                      <span className="numeric text-caption text-subtle-foreground">
                        {pillar.kicker}
                      </span>
                    </div>
                    <h3 className="mt-5 font-serif text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-foreground">
                      {pillar.title}
                    </h3>
                    <p className="mt-2.5 max-w-[38ch] font-serif text-[17px] leading-[1.75] text-muted-foreground">
                      {pillar.copy}
                    </p>
                  </div>
                </ScrollReveal>
              ))}
            </div>
          </div>
        </ScrollReveal>
      </section>

      <footer className="relative z-10 border-t border-hairline px-5 py-6 sm:px-8">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col items-center justify-between gap-3 text-center text-ui-sm text-subtle-foreground sm:flex-row sm:text-left">
          <span className="font-serif text-foreground/80">
            Symposium — Learning Across Dimensions
          </span>
          <span className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/login"
              className="rounded-sm underline decoration-hairline underline-offset-4 transition-colors hover:text-foreground focus-ring lg:hidden"
            >
              Sign in
            </Link>
            <ThemeSwitcher
              variant="segmented"
              className="w-[260px] xl:hidden"
            />
            <span className="hidden text-caption sm:inline">
              {replay ? "Replaying the introduction" : "Choose a theme, then begin"}
            </span>
          </span>
        </div>
      </footer>
    </div>
  );
}
