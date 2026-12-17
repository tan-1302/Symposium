"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  LIMITS,
  humanizeToken,
} from "@/domain/contracts";
import {
  getObservationKindLabel,
  type GraphNodeDTO,
} from "@/domain/graph";

/**
 * Ordered, keyboard-accessible member picker. Selected order is the stored
 * membership ordinal; Self-Strings pass `exact={2}`.
 */
export function MemberPicker({
  id,
  candidates,
  value,
  onChange,
  exact,
  min = 2,
  error,
  disabled,
}: {
  id: string;
  candidates: readonly GraphNodeDTO[];
  value: readonly string[];
  onChange: (memberIds: string[]) => void;
  exact?: number;
  min?: number;
  error?: string;
  disabled?: boolean;
}) {
  const [filter, setFilter] = React.useState("");
  const byId = React.useMemo(
    () => new Map(candidates.map((node) => [node.id, node])),
    [candidates],
  );
  const needle = filter.trim().toLocaleLowerCase();
  const available = candidates.filter(
    (node) =>
      !value.includes(node.id) &&
      (!needle ||
        node.title.toLocaleLowerCase().includes(needle) ||
        node.kind.includes(needle) ||
        (node.dimension ?? "").toLocaleLowerCase().includes(needle)),
  );
  const atLimit = exact ? value.length >= exact : value.length >= LIMITS.members;

  function move(index: number, delta: number) {
    const next = [...value];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  }

  return (
    <div>
      <div className="glass-inset rounded-2xl p-3">
        <p className="label-mono px-1 text-subtle-foreground">
          Selected members ({value.length}
          {exact ? `/${exact}` : `/${LIMITS.members}`})
        </p>
        {value.length === 0 ? (
          <p className="px-1 py-2.5 text-ui-sm text-subtle-foreground">
            Choose {exact ?? min} or more observations below.
          </p>
        ) : (
          <ol aria-label="Ordered relationship members" className="mt-1.5">
            {value.map((memberId, index) => {
              const label = byId.get(memberId)?.title ?? "Unknown observation";
              return (
                <li
                  key={memberId}
                  className="flex items-center gap-1.5 border-t border-hairline py-1.5 first:border-t-0"
                >
                  <span className="numeric w-5 shrink-0 text-center text-caption text-subtle-foreground">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-ui-sm text-foreground">
                    {label}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={disabled || index === 0}
                    onClick={() => move(index, -1)}
                    aria-label={`Move ${label} earlier`}
                  >
                    <ArrowUp
                      className="size-4"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={disabled || index === value.length - 1}
                    onClick={() => move(index, 1)}
                    aria-label={`Move ${label} later`}
                  >
                    <ArrowDown
                      className="size-4"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={disabled}
                    onClick={() =>
                      onChange(value.filter((item) => item !== memberId))
                    }
                    aria-label={`Remove ${label}`}
                  >
                    <X className="size-4" strokeWidth={2} aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <label htmlFor={`${id}-filter`} className="sr-only">
        Filter observations
      </label>
      <Input
        id={`${id}-filter`}
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        placeholder="Filter observations by title, kind or dimension"
        className="mt-3"
        autoComplete="off"
      />

      <ul
        aria-label="Available observations"
        className="scrollbar-subtle mt-2 max-h-56 overflow-y-auto rounded-2xl border border-hairline"
      >
        {available.length === 0 ? (
          <li className="px-3.5 py-3.5 text-ui-sm text-subtle-foreground">
            {candidates.length === 0
              ? "Create an observation first, then build a relationship."
              : "No unselected observations match this filter."}
          </li>
        ) : (
          available.map((node) => (
            <li
              key={node.id}
              className="border-b border-hairline last:border-b-0"
            >
              <button
                type="button"
                disabled={disabled || atLimit}
                onClick={() => onChange([...value, node.id])}
                className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left outline-none transition-colors duration-150 hover:bg-surface-hover/50 focus-ring disabled:opacity-50"
                aria-label={`Add ${node.title}`}
              >
                <Plus
                  className="size-4 shrink-0 text-subtle-foreground"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate text-ui-sm text-foreground">
                  {node.title}
                </span>
                {node.dimension ? (
                  <span className="label-mono shrink-0 text-subtle-foreground">
                    {humanizeToken(node.dimension)}
                  </span>
                ) : null}
                <Badge tone="outline">
                  {getObservationKindLabel(node.kind)}
                </Badge>
              </button>
            </li>
          ))
        )}
      </ul>

      {error ? (
        <p role="alert" className="mt-1.5 text-ui-sm text-foreground">
          {error}
        </p>
      ) : (
        <p className="mt-1.5 text-caption text-subtle-foreground">
          {exact
            ? `Exactly ${exact} distinct nodes; order is preserved.`
            : "At least two distinct nodes; order is preserved."}
        </p>
      )}

    </div>
  );
}
