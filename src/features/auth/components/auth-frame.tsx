"use client";

import * as React from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/features/shell/components/brand-mark";
import { ThemeSwitcher } from "@/features/theme/theme-switcher";

export function AuthFrame({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <Link href="/" className="flex items-center gap-3">
          <BrandMark />
          <span className="flex flex-col">
            <span className="text-ui font-medium text-foreground">Symposium</span>
            <span className="label-mono text-subtle-foreground">
              Learning Across Dimensions
            </span>
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <Badge tone="outline">Mock auth</Badge>
          <div className="hidden sm:block">
            <ThemeSwitcher variant="segmented" />
          </div>
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-6">
        <section className="surface-card w-full max-w-xl rounded-3xl p-5 sm:p-7">
          <p className="label-mono text-subtle-foreground">FE-11 · Account access</p>
          <h1 className="mt-1 text-heading-lg font-medium tracking-tight text-foreground">
            {title}
          </h1>
          <p className="mt-2 text-ui-sm text-muted-foreground">{description}</p>
          <div
            role="note"
            className="glass-inset mt-4 rounded-2xl border border-hairline p-3 text-caption text-muted-foreground"
          >
            <strong className="font-medium text-foreground">
              Explicit demo notice:
            </strong>{" "}
            mock authentication uses fake identities only. Passwords are never
            stored, hashed, verified or logged, and no email or real
            verification is sent. Supabase Auth integration arrives in FE-12.
          </div>
          <div className="mt-5">{children}</div>
          {footer ? (
            <div className="mt-5 border-t border-hairline pt-4 text-caption text-muted-foreground">
              {footer}
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}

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
    <label htmlFor={id} className="flex flex-col gap-1.5">
      <span className="label-mono text-subtle-foreground">{label}</span>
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
        className="h-10 rounded-xl border border-hairline bg-transparent px-3 text-ui-sm text-foreground outline-none placeholder:text-subtle-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)] disabled:opacity-60"
      />
      {error ? (
        <span id={`${id}-hint`} role="alert" className="text-caption text-foreground">
          {error}
        </span>
      ) : hint ? (
        <span id={`${id}-hint`} className="text-caption text-subtle-foreground">
          {hint}
        </span>
      ) : null}
    </label>
  );
}
