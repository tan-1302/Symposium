"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Compass, Network, Sparkles } from "lucide-react";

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
    icon: Sparkles,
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
            <span className="text-ui font-semibold tracking-[-0.02em] text-foreground">
              Symposium
            </span>
            <span className="label-mono text-subtle-foreground">
              Knowledge OS
            </span>
          </span>
        </Link>

        <div className="flex items-center gap-2.5">
          <ThemeSwitcher
            variant="segmented"
            className="hidden w-[280px] sm:flex"
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={enterSymposium}
            className="hidden h-11 px-4 text-ui sm:inline-flex"
          >
            Skip intro
          </Button>
        </div>
      </header>

      <section className="relative mx-auto grid min-h-[calc(100dvh-96px)] w-full max-w-[1440px] items-center gap-8 px-5 pt-4 pb-14 sm:px-8 lg:grid-cols-[1.06fr_0.94fr] lg:gap-6 lg:pb-20">
        <div className="relative z-10 flex flex-col items-center text-center lg:items-start lg:text-left">
          <p
            className="intro-rise label-mono text-subtle-foreground"
            style={{ "--intro-delay": "40ms" } as React.CSSProperties}
          >
            A private knowledge workstation
          </p>
          <h1
            className="intro-mark mt-4 text-[clamp(3.1rem,10vw,6.6rem)] leading-[0.94] font-semibold tracking-[-0.055em] text-foreground"
            style={{ "--intro-delay": "120ms" } as React.CSSProperties}
          >
            SYMPOSIUM
          </h1>
          <p
            className="intro-rise mt-5 text-[clamp(1.2rem,2.4vw,1.65rem)] font-medium tracking-[-0.02em] text-foreground"
            style={{ "--intro-delay": "260ms" } as React.CSSProperties}
          >
            Learning Across Dimensions
          </p>
          <p
            className="intro-rise mt-5 max-w-[34rem] font-serif text-[clamp(1.05rem,1.8vw,1.3rem)] leading-relaxed text-muted-foreground"
            style={{ "--intro-delay": "360ms" } as React.CSSProperties}
          >
            A space to explore ideas, discover connections and build your own
            universe of knowledge.
          </p>
          <div
            className="intro-rise mt-9 flex w-full flex-col items-stretch gap-3 sm:w-auto sm:flex-row sm:items-center"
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
          <div className="surface-card rounded-[2rem] p-7 sm:p-12">
            <div className="max-w-2xl">
              <p className="label-mono text-subtle-foreground">
                A research studio for connected thought
              </p>
              <h2 className="mt-3 text-[clamp(1.75rem,3.5vw,2.5rem)] leading-[1.12] font-semibold tracking-[-0.035em] text-foreground">
                Think in observations, relationships and long-form research.
              </h2>
            </div>
            <div className="mt-10 grid gap-8 md:grid-cols-3">
              {PILLARS.map((pillar, index) => (
                <ScrollReveal key={pillar.title} delay={index * 110}>
                  <div className="flex h-full flex-col">
                    <span className="glass-float flex size-12 items-center justify-center rounded-2xl text-foreground">
                      <pillar.icon
                        className="size-6"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    </span>
                    <h3 className="mt-5 text-title-lg font-semibold tracking-[-0.02em] text-foreground">
                      {pillar.title}
                    </h3>
                    <p className="mt-2 font-serif text-[17px] leading-relaxed text-muted-foreground">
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
          <span>Symposium — Learning Across Dimensions</span>
          <span className="flex items-center gap-2">
            <ThemeSwitcher
              variant="segmented"
              className="w-[260px] sm:hidden"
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
