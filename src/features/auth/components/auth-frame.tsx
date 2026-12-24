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
    <div className="min-h-dvh bg-canvas text-foreground lg:grid lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
      <aside className="relative hidden overflow-hidden border-r border-hairline bg-surface-recessed lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:justify-between lg:px-10 lg:py-11 xl:px-14 xl:py-14">
        <KnowledgeSphere
          decorative
          className="pointer-events-none absolute -right-40 bottom-[-12%] h-[620px] w-[620px] opacity-[0.16] xl:-right-28"
        />

        <Link
          href="/"
          className="relative z-10 flex w-fit items-center gap-3 rounded-2xl outline-none focus-ring"
          aria-label="Symposium home"
        >
          <BrandMark className="size-11 rounded-2xl" />
          <span className="flex flex-col">
            <span className="font-serif text-[1.45rem] leading-none font-semibold tracking-[-0.02em] text-foreground">
              Symposium
            </span>
            <span className="label-mono mt-1.5 text-subtle-foreground">
              Learning Across Dimensions
            </span>
          </span>
        </Link>

        <div className="relative z-10 max-w-[30rem]">
          <p className="label-mono text-subtle-foreground">
            A private intellectual library
          </p>
          <p className="mt-4 font-serif text-[clamp(2rem,3.1vw,2.85rem)] leading-[1.14] font-medium tracking-[-0.02em] text-foreground">
            Curiosity, given room to think.
          </p>
          <p className="mt-5 font-serif text-[1.08rem] leading-[1.75] text-muted-foreground">
            An independent research workstation for observations, connections
            and long-form inquiry. Your workspace stays private, your reasoning
            stays yours, and every explanation is earned through investigation.
          </p>
        </div>

        <div className="relative z-10 flex flex-col gap-4">
          <ThemeSwitcher variant="segmented" className="w-full max-w-[280px]" />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-caption text-subtle-foreground">
            <Link
              href="/intro"
              className="rounded-sm underline decoration-hairline underline-offset-4 transition-colors hover:text-foreground focus-ring"
            >
              Replay the introduction
            </Link>
            <span aria-hidden="true">Learning Across Dimensions</span>
          </div>
        </div>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="flex items-center justify-between gap-3 px-5 py-5 sm:px-8 lg:px-12 xl:px-16">
          <Link
            href="/"
            className="flex items-center gap-3 rounded-2xl outline-none focus-ring lg:hidden"
            aria-label="Symposium home"
          >
            <BrandMark />
            <span className="flex flex-col">
              <span className="font-serif text-title font-semibold tracking-[-0.02em] text-foreground">
                Symposium
              </span>
              <span className="label-mono mt-0.5 text-subtle-foreground">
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
            <div className="hidden w-[280px] sm:block lg:hidden">
              <ThemeSwitcher variant="segmented" />
            </div>
          </div>
        </header>

        <main className="flex flex-1 items-start justify-center px-5 pt-4 pb-14 sm:px-8 lg:items-center lg:px-12 lg:py-10 xl:px-16">
          <div className="motion-rise-enter w-full max-w-[520px]">
            <p className="label-mono text-subtle-foreground">
              Enter your workspace
            </p>
            <h1 className="mt-3 font-serif text-[clamp(2.1rem,4.4vw,2.9rem)] leading-[1.08] font-medium tracking-[-0.02em] text-foreground">
              {title}
            </h1>
            <p className="mt-3 max-w-[46ch] text-ui leading-relaxed text-muted-foreground">
              {description}
            </p>

            <div
              role="note"
              className="mt-5 rounded-xl border border-hairline bg-tint px-4 py-3 text-caption leading-relaxed text-muted-foreground"
            >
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
  "glass-inset h-11 w-full rounded-xl px-3.5 text-ui text-foreground outline-none placeholder:text-subtle-foreground transition-[border-color,background-color] duration-150 focus-ring focus-visible:border-hairline-strong disabled:cursor-not-allowed disabled:opacity-55 aria-invalid:border-danger-border";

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
          className="absolute top-1/2 right-1 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-subtle-foreground outline-none transition-colors duration-150 hover:bg-tint hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-50"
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
