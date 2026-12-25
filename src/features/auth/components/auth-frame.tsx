"use client";

import * as React from "react";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { KnowledgeSphere } from "@/features/entry/components/knowledge-sphere";
import { BrandMark } from "@/features/shell/components/brand-mark";
import { ThemeSwitcher } from "@/features/theme/theme-switcher";

/**
 * Split-screen editorial frame for every account surface. The left "library
 * wall" establishes Symposium's identity on desktop; the right column carries
 * the form and scrolls naturally with the document on every viewport.
 */
export function AuthFrame({
  title,
  description,
  children,
  footer,
  isApiMode = false,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  isApiMode?: boolean;
}) {
  return (
    <div className="min-h-dvh bg-canvas text-foreground lg:grid lg:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)]">
      <aside className="relative hidden overflow-hidden border-r border-hairline bg-surface-recessed lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:justify-between lg:px-10 lg:py-11 xl:px-14 xl:py-14">
        <div aria-hidden="true" className="atmosphere-field opacity-90" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-px bg-[linear-gradient(180deg,transparent,var(--accent),transparent)] opacity-50"
        />
        <KnowledgeSphere
          decorative
          className="pointer-events-none absolute -right-40 bottom-[-12%] h-[620px] w-[620px] opacity-[0.18] xl:-right-28"
        />

        <Link
          href="/"
          className="relative z-10 flex w-fit items-center gap-3 rounded-[11px] outline-none focus-ring"
          aria-label="Symposium home"
        >
          <BrandMark className="size-11 rounded-[11px]" />
          <span className="flex flex-col">
            <span className="font-serif text-[1.5rem] leading-none font-semibold tracking-[-0.03em] text-foreground">
              Symposium
            </span>
            <span className="mt-1.5 font-mono text-[8.5px] tracking-[0.15em] text-subtle-foreground uppercase">
              Learning Across Dimensions
            </span>
          </span>
        </Link>

        <div className="relative z-10 max-w-[31rem]">
          <p className="chapter-overline">A private intellectual library</p>
          <p className="mt-5 font-serif text-[clamp(2.1rem,3.3vw,3.05rem)] leading-[1.08] font-medium tracking-[-0.03em] text-foreground">
            Curiosity, given{" "}
            <span className="editorial-italic text-[var(--accent-ink)]">
              room to think.
            </span>
          </p>
          <p className="mt-5 max-w-[44ch] font-serif text-[1.08rem] leading-[1.75] text-muted-foreground">
            An independent research workstation for observations, connections
            and long-form inquiry. Your workspace stays private, your reasoning
            stays yours, and every explanation is earned through investigation.
          </p>
          <div className="mt-8 grid max-w-[26rem] grid-cols-3 gap-3 border-t border-hairline pt-4">
            {["Observe", "Connect", "Research"].map((label, index) => (
              <div key={label} className="flex flex-col gap-1">
                <span className="numeric text-[10px] text-subtle-foreground">
                  0{index + 1}
                </span>
                <span className="font-serif text-ui-sm font-medium text-foreground">
                  {label}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex flex-col gap-4">
          <ThemeSwitcher variant="segmented" className="w-full max-w-[282px]" />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-caption text-subtle-foreground">
            <Link
              href="/intro"
              className="rounded-sm underline decoration-hairline underline-offset-4 transition-colors hover:text-foreground focus-ring"
            >
              Replay the introduction
            </Link>
            <span aria-hidden="true" className="text-hairline-strong">·</span>
            <span className="font-mono text-[9.5px] tracking-[0.1em] uppercase">
              Learning Across Dimensions
            </span>
          </div>
        </div>
      </aside>

      <div className="relative flex min-h-dvh min-w-0 flex-col">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(70%_80%_at_80%_0%,var(--atmosphere-glow),transparent_70%)]"
        />
        <header className="relative flex items-center justify-between gap-3 px-5 py-5 sm:px-8 lg:px-12 xl:px-16">
          <Link
            href="/"
            className="flex items-center gap-3 rounded-[11px] outline-none focus-ring lg:hidden"
            aria-label="Symposium home"
          >
            <BrandMark />
            <span className="flex flex-col">
              <span className="font-serif text-[1.2rem] leading-none font-semibold tracking-[-0.028em] text-foreground">
                Symposium
              </span>
              <span className="mt-1 font-mono text-[8px] tracking-[0.14em] text-subtle-foreground uppercase">
                Learning Across Dimensions
              </span>
            </span>
          </Link>
          <div className="hidden lg:block">
            <p className="label-mono text-subtle-foreground">Account access</p>
          </div>
          <div className="flex items-center gap-2.5">
            <Badge tone="outline" data-testid="auth-mode-badge">
              {isApiMode ? "Server session" : "Demo mode"}
            </Badge>
            <div className="hidden w-[282px] sm:block lg:hidden">
              <ThemeSwitcher variant="segmented" />
            </div>
          </div>
        </header>

        <main className="relative flex flex-1 items-start justify-center px-5 pt-4 pb-14 sm:px-8 lg:items-center lg:px-12 lg:py-10 xl:px-16">
          <div className="motion-rise-enter w-full max-w-[500px]">
            <p className="chapter-overline">Enter your workspace</p>
            <h1 className="mt-4 font-serif text-[clamp(2.2rem,4.6vw,3.05rem)] leading-[1.04] font-medium tracking-[-0.032em] text-foreground">
              {title}
            </h1>
            <p className="mt-3.5 max-w-[46ch] text-ui leading-relaxed text-muted-foreground">
              {description}
            </p>

            <div
              role="note"
              className="relative mt-5 overflow-hidden rounded-[11px] border border-hairline bg-tint px-4 py-3 text-caption leading-relaxed text-muted-foreground"
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-[2px] bg-[var(--accent)] opacity-70"
              />
              <strong className="font-medium text-foreground">
                Explicit demo notice:
              </strong>{" "}
              mock authentication uses fake identities only. Passwords are never
              stored, hashed, verified or logged, and no email or real
              verification is sent. Supabase Auth integration arrives in FE-12.
            </div>

            <div className="mt-6">{children}</div>
            {footer ? (
              <div className="mt-6 border-t border-hairline pt-4 text-caption leading-relaxed text-muted-foreground">
                {footer}
              </div>
            ) : null}
            <div className="mt-6 sm:hidden">
              <ThemeSwitcher variant="segmented" />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

const fieldClass =
  "glass-inset h-11 w-full rounded-[10px] px-3.5 text-ui text-foreground outline-none placeholder:text-subtle-foreground transition-[border-color,background-color] duration-150 hover:border-hairline-strong focus-ring focus-visible:border-[var(--accent-border)] disabled:cursor-not-allowed disabled:opacity-55 aria-invalid:border-danger-border";

export function AuthTextField({
  id,
  label,
  type = "text",
  value,
  onChange,
  error,
  hint,
  autoComplete = "off",
  disabled,
  inputRef,
  placeholder,
  testId,
  readOnly,
}: {
  id: string;
  label: string;
  type?: string;
  value?: string;
  onChange?: (value: string) => void;
  error?: string;
  hint?: string;
  autoComplete?: string;
  disabled?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
  placeholder?: string;
  testId?: string;
  readOnly?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="label-mono text-subtle-foreground">
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        data-testid={testId}
        type={type}
        value={value}
        onChange={
          onChange ? (event) => onChange(event.target.value) : undefined
        }
        readOnly={readOnly}
        autoComplete={autoComplete}
        spellCheck={false}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-hint` : undefined}
        className={fieldClass}
      />
      {error ? (
        <span
          id={`${id}-hint`}
          role="alert"
          className="text-caption text-danger"
        >
          {error}
        </span>
      ) : hint ? (
        <span id={`${id}-hint`} className="text-caption text-subtle-foreground">
          {hint}
        </span>
      ) : null}
    </div>
  );
}

export function AuthPasswordField({
  id,
  label,
  value,
  defaultValue,
  onChange,
  error,
  hint,
  autoComplete = "off",
  disabled,
  inputRef,
  placeholder,
  testId,
  readOnly,
}: {
  id: string;
  label: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  error?: string;
  hint?: string;
  autoComplete?: string;
  disabled?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
  placeholder?: string;
  testId?: string;
  readOnly?: boolean;
}) {
  const [visible, setVisible] = React.useState(false);

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="label-mono text-subtle-foreground">
        {label}
      </label>
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          data-testid={testId}
          type={visible ? "text" : "password"}
          value={value}
          defaultValue={defaultValue}
          onChange={
            onChange ? (event) => onChange(event.target.value) : undefined
          }
          readOnly={readOnly}
          autoComplete={autoComplete}
          spellCheck={false}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-hint` : undefined}
          className={`${fieldClass} pr-12`}
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          aria-controls={id}
          title={visible ? "Hide password" : "Show password"}
          disabled={disabled}
          data-testid={testId ? `${testId}-visibility` : undefined}
          className="absolute top-1/2 right-1 flex size-9 -translate-y-1/2 items-center justify-center rounded-[8px] text-subtle-foreground outline-none transition-colors duration-150 hover:bg-tint hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-50"
        >
          {visible ? (
            <EyeOff className="size-4" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Eye className="size-4" strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>
      </div>
      {error ? (
        <span
          id={`${id}-hint`}
          role="alert"
          className="text-caption text-danger"
        >
          {error}
        </span>
      ) : hint ? (
        <span id={`${id}-hint`} className="text-caption text-subtle-foreground">
          {hint}
        </span>
      ) : null}
    </div>
  );
}
