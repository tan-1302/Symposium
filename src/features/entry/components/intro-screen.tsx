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
    copy: "Capture formal observations and private self-observations without forcing a taxonomy or an algorithm on your thinking.",
  },
  {
    icon: Network,
    title: "Connect",
    copy: "Trace connections and personal strings across dimensions. Explore the graph, follow trails and keep the original context intact.",
  },
  {
    icon: BookOpen,
    title: "Research",
    copy: "Build a long-form private research practice around every observation and relationship — at your own pace, with your own words.",
  },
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
      <header className="relative z-20 mx-auto flex w-full max-w-[1440px] items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <Link
          href={HOME_PATH}
          className="flex items-center gap-3 rounded-full outline-none focus-ring"
          aria-label="Symposium Home"
        >
          <BrandMark className="size-10 rounded-2xl" />
          <span className="flex flex-col">
            <span className="font-serif text-title font-semibold tracking-[-0.02em] text-foreground">
              Symposium
            </span>
            <span className="label-mono text-subtle-foreground">
              Learning Across Dimensions
            </span>
          </span>
        </Link>

        <nav aria-label="Account access" className="flex items-center gap-2">
          <ThemeSwitcher
            variant="segmented"
            className="hidden w-[280px] xl:flex"
          />
          <Link
            href="/login"
            className="hidden h-11 items-center rounded-full border border-hairline px-4 text-ui-sm font-medium text-foreground transition-colors duration-150 hover:border-hairline-strong hover:bg-tint focus-ring sm:inline-flex"
          >
            Sign in
          </Link>
          <Link
            href="/register"
            className="hidden h-11 items-center rounded-full px-3 text-ui-sm text-muted-foreground transition-colors duration-150 hover:text-foreground focus-ring lg:inline-flex"
          >
            Create account
          </Link>
          <Button
            variant="ghost"
            size="sm"
            onClick={enterSymposium}
            className="hidden h-11 px-4 text-ui sm:inline-flex"
          >
            Skip intro
          </Button>
        </nav>
      </header>

      <section className="relative mx-auto grid min-h-[calc(100dvh-96px)] w-full max-w-[1440px] items-center gap-8 px-5 pt-4 pb-14 sm:px-8 lg:grid-cols-[1.06fr_0.94fr] lg:gap-6 lg:pb-20">
        <div className="relative z-10 flex flex-col items-center text-center lg:items-start lg:text-left">
          <p
            className="intro-rise label-mono text-subtle-foreground"
            style={{ "--intro-delay": "40ms" } as React.CSSProperties}
          >
            A private intellectual library
          </p>
          <h1
            className="intro-mark mt-4 font-serif text-[clamp(2.8rem,7.8vw,6.2rem)] leading-[0.94] font-medium tracking-[-0.03em] text-foreground"
            style={{ "--intro-delay": "120ms" } as React.CSSProperties}
          >
            SYMPOSIUM
          </h1>
          <p
            className="intro-rise mt-5 font-serif text-[clamp(1.3rem,2.5vw,1.75rem)] leading-tight font-medium tracking-[-0.01em] text-foreground"
            style={{ "--intro-delay": "260ms" } as React.CSSProperties}
          >
            Learning Across Dimensions
          </p>
          <p
            className="intro-rise mt-4 max-w-[36rem] font-serif text-[clamp(1.05rem,1.8vw,1.28rem)] leading-[1.7] text-muted-foreground"
            style={{ "--intro-delay": "360ms" } as React.CSSProperties}
          >
            A space to explore ideas, discover connections and build your own
            universe of knowledge.
          </p>
          <div
            className="intro-rise mt-9 flex w-full flex-col items-stretch gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center"
            style={{ "--intro-delay": "480ms" } as React.CSSProperties}
          >
            <Button
              size="lg"
              className="h-14 gap-2.5 px-8 text-ui-lg"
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
              className="inline-flex h-14 items-center justify-center rounded-full border border-hairline px-6 text-ui font-medium text-foreground transition-colors duration-150 hover:border-hairline-strong hover:bg-tint focus-ring"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="inline-flex h-14 items-center justify-center rounded-full px-5 text-ui text-muted-foreground transition-colors duration-150 hover:text-foreground focus-ring sm:hidden"
            >
              Create account
            </Link>
            <Button
              variant="ghost"
              size="lg"
              className="h-14 px-6 text-ui sm:hidden"
              onClick={enterSymposium}
            >
              Skip intro
            </Button>
          </div>
          <p
            className="intro-rise mt-6 text-ui-sm text-subtle-foreground"
            style={{ "--intro-delay": "580ms" } as React.CSSProperties}
          >
            Private workspace · Local demo data · Your thinking stays yours
          </p>
        </div>

        <div
          ref={parallaxRef}
          className="pointer-events-none relative z-0 flex items-center justify-center lg:justify-end"
        >
          <KnowledgeSphere
            decorative
            className="h-[min(74vw,340px)] w-[min(74vw,340px)] opacity-80 sm:h-[440px] sm:w-[440px] lg:h-[min(47vw,640px)] lg:w-[min(47vw,640px)]"
          />
        </div>
      </section>

      <section className="relative z-10 mx-auto w-full max-w-[1280px] px-5 pb-24 sm:px-8">
        <ScrollReveal>
          <div className="border-t border-hairline pt-10 sm:pt-14">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl">
                <p className="label-mono text-subtle-foreground">
                  A research studio for connected thought
                </p>
                <h2 className="mt-3 font-serif text-[clamp(1.85rem,3.4vw,2.6rem)] leading-[1.12] font-medium tracking-[-0.02em] text-foreground">
                  Think in observations, relationships and long-form research.
                </h2>
              </div>
              <Link
                href="/login"
                className="inline-flex h-11 w-fit items-center gap-2 rounded-full border border-hairline px-4 text-ui-sm font-medium text-foreground transition-colors duration-150 hover:border-hairline-strong hover:bg-tint focus-ring"
              >
                Sign in to your library
                <ArrowRight className="size-4" strokeWidth={1.8} aria-hidden="true" />
              </Link>
            </div>
            <div className="mt-10 grid gap-8 border-t border-hairline pt-8 md:grid-cols-3 md:gap-10">
              {PILLARS.map((pillar, index) => (
                <ScrollReveal key={pillar.title} delay={index * 110}>
                  <div className="flex h-full flex-col">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex size-10 items-center justify-center rounded-full border border-hairline-strong text-foreground">
                        <pillar.icon
                          className="size-[18px]"
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                      </span>
                      <span className="numeric text-caption text-subtle-foreground">
                        0{index + 1}
                      </span>
                    </div>
                    <h3 className="mt-5 font-serif text-title-lg font-semibold tracking-[-0.01em] text-foreground">
                      {pillar.title}
                    </h3>
                    <p className="mt-2 font-serif text-[17px] leading-[1.75] text-muted-foreground">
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
          <span className="font-serif">Symposium — Learning Across Dimensions</span>
          <span className="flex items-center gap-3">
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
            <span className="hidden sm:inline">
              {replay ? "Replaying the introduction" : "Choose a theme, then begin"}
            </span>
          </span>
        </div>
      </footer>
    </div>
  );
}
