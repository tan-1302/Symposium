"use client";

import * as React from "react";
import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LIMITS, humanizeToken, normalizeTags } from "@/domain/contracts";

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  secondary,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  required?: boolean;
  secondary?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-4 first:mt-0">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="label-mono text-subtle-foreground">
          {label}
          {required ? <span aria-hidden="true"> *</span> : null}
        </label>
        {secondary}
      </div>
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p role="alert" className="mt-1.5 text-ui-sm text-foreground">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-caption leading-relaxed text-subtle-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const DIMENSION_SUGGESTIONS = [
  "physics",
  "mathematics",
  "computing",
  "arts",
  "biology",
] as const;

export function DimensionField({
  id,
  value,
  onChange,
  error,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const listId = `${id}-suggestions`;

  return (
    <>
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Open dimension (optional)"
        maxLength={LIMITS.dimension}
        list={listId}
        aria-invalid={Boolean(error)}
        autoComplete="off"
      />
      <datalist id={listId}>
        {DIMENSION_SUGGESTIONS.map((suggestion) => (
          <option key={suggestion} value={suggestion}>
            {humanizeToken(suggestion)}
          </option>
        ))}
      </datalist>
    </>
  );
}

export function TagField({
  id,
  value,
  onChange,
  error,
}: {
  id: string;
  value: readonly string[];
  onChange: (tags: string[]) => void;
  error?: string;
}) {
  const [draft, setDraft] = React.useState("");
  const inputId = `${id}-input`;

  function commitDraft() {
    const candidate = draft.trim();
    if (!candidate) return;
    const next = normalizeTags([...value, candidate]);
    onChange(next.slice(0, LIMITS.tags));
    setDraft("");
  }

  function removeTag(tag: string) {
    onChange(value.filter((item) => item !== tag));
  }

  return (
    <div>
      <div className="flex gap-2">
        <Input
          id={id}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault();
              commitDraft();
            }
            if (
              event.key === "Backspace" &&
              !draft &&
              value.length > 0
            ) {
              removeTag(value[value.length - 1]);
            }
          }}
          placeholder="Add a tag and press Enter"
          maxLength={LIMITS.tag}
          aria-invalid={Boolean(error)}
          aria-describedby={`${inputId}-count`}
          autoComplete="off"
        />
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          onClick={commitDraft}
          aria-label="Add tag"
          disabled={!draft.trim() || value.length >= LIMITS.tags}
        >
          <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
        </Button>
      </div>
      <ul aria-label="Selected tags" className="mt-2 flex flex-wrap gap-1.5">
        {value.map((tag) => (
          <li key={tag}>
            <span className="glass inline-flex items-center gap-1.5 rounded-full py-1 pr-1.5 pl-3 text-ui-sm text-foreground">
              {tag}
              <button
                type="button"
                onClick={() => removeTag(tag)}
                aria-label={`Remove tag ${tag}`}
                className="flex size-5 items-center justify-center rounded-full text-subtle-foreground outline-none focus-ring hover:text-foreground"
              >
                <X className="size-3" strokeWidth={2} aria-hidden="true" />
              </button>
            </span>
          </li>
        ))}
      </ul>
      <p
        id={`${inputId}-count`}
        className="numeric mt-1.5 text-caption text-subtle-foreground"
      >
        {value.length}/{LIMITS.tags} tags
      </p>
    </div>
  );
}
