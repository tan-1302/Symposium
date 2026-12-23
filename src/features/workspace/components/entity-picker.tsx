"use client";

import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { humanizeToken, type EntityRef } from "@/domain/contracts";
import {
  useWorkspaceEntityOptions,
  useWorkspaceEntitySearch,
  type EntityOption,
} from "@/features/workspace/queries/workspace-queries";

function refKey(ref: EntityRef): string {
  return `${ref.type}:${ref.id}`;
}

function matchesTerm(option: EntityOption, term: string): boolean {
  if (!term) return true;
  return [option.title, option.kind, option.safeSummary, option.ref.type]
    .join(" ")
    .toLowerCase()
    .includes(term);
}

export function EntityPicker({
  idPrefix,
  selected,
  onChange,
  disabled = false,
  max = 24,
}: {
  idPrefix: string;
  selected: readonly EntityRef[];
  onChange: (next: EntityRef[]) => void;
  disabled?: boolean;
  max?: number;
}) {
  const options = useWorkspaceEntityOptions();
  const [filter, setFilter] = React.useState("");
  const normalizedFilter = filter.trim();
  const term = normalizedFilter.toLowerCase();
  const deferredFilter = React.useDeferredValue(normalizedFilter);
  const remoteSearch = useWorkspaceEntitySearch(deferredFilter);
  const remoteSearchCurrent = deferredFilter === normalizedFilter;
  const searchBusy =
    term.length >= 2 &&
    (!remoteSearchCurrent ||
      remoteSearch.isPending ||
      remoteSearch.isFetching);
  const searchFailed = remoteSearchCurrent && remoteSearch.isError;
  const searchComplete =
    term.length < 2 ||
    (remoteSearchCurrent && remoteSearch.isSuccess) ||
    searchFailed;

  const selectedKeys = React.useMemo(
    () => new Set(selected.map(refKey)),
    [selected],
  );
  const knownOptions = React.useMemo(() => {
    const map = new Map<string, EntityOption>();
    for (const option of options.data ?? []) {
      map.set(refKey(option.ref), option);
    }
    for (const option of remoteSearch.data ?? []) {
      const key = refKey(option.ref);
      if (!map.has(key)) map.set(key, option);
    }
    return map;
  }, [options.data, remoteSearch.data]);
  const filtered = React.useMemo(() => {
    const base = options.data ?? [];
    const local = term ? base.filter((option) => matchesTerm(option, term)) : base;
    const merged = new Map<string, EntityOption>();
    for (const option of local) {
      merged.set(refKey(option.ref), option);
    }
    if (term.length >= 2 && remoteSearchCurrent && remoteSearch.data) {
      for (const option of remoteSearch.data) {
        if (!matchesTerm(option, term)) continue;
        const key = refKey(option.ref);
        if (!merged.has(key)) merged.set(key, option);
      }
    }
    return [...merged.values()];
  }, [options.data, remoteSearch.data, remoteSearchCurrent, term]);

  function toggle(ref: EntityRef, checked: boolean) {
    const key = refKey(ref);
    if (checked) {
      if (selectedKeys.has(key) || selected.length >= max) return;
      onChange([...selected, ref]);
    } else {
      onChange(selected.filter((candidate) => refKey(candidate) !== key));
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid={`${idPrefix}-entity-picker`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="label-mono text-subtle-foreground">
          Linked observations &amp; connections
        </span>
        <span className="text-caption text-subtle-foreground">
          {selected.length}/{max} linked
        </span>
      </div>
      {selected.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Selected entities">
          {selected.map((ref) => {
            const option = knownOptions.get(refKey(ref));
            return (
              <li key={refKey(ref)}>
                <span className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface px-2 py-0.5 text-caption text-foreground">
                  <span className="text-subtle-foreground">
                    {ref.type === "observation" ? "Observation" : "Connection"}
                  </span>
                  {option?.title ?? ref.id.slice(0, 8)}
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`Remove link to ${option?.title ?? ref.id}`}
                    onClick={() => toggle(ref, false)}
                    className="ml-0.5 rounded-full px-1 text-subtle-foreground hover:text-foreground focus-ring disabled:opacity-50"
                  >
                    ×
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      <input
        type="search"
        value={filter}
        disabled={disabled}
        aria-label="Filter entities"
        placeholder="Search all workspace entities by title or kind…"
        onChange={(event) => setFilter(event.target.value)}
        className="h-9 w-full rounded-lg border border-hairline bg-surface px-2.5 text-ui-sm text-foreground outline-none placeholder:text-subtle-foreground focus-ring focus-visible:border-hairline-strong"
      />
      {term.length === 1 ? (
        <p className="text-caption text-subtle-foreground">
          Type at least two characters to search all workspace entities.
        </p>
      ) : null}
      {searchBusy ? (
        <p className="text-caption text-subtle-foreground" role="status">
          Searching all workspace entities…
        </p>
      ) : null}
      {searchFailed ? (
        <div className="flex items-center gap-2" role="alert">
          <p className="text-caption text-foreground">
            Workspace entity search failed.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void remoteSearch.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : null}
      {options.isPending ? (
        <p className="text-caption text-subtle-foreground" role="status">
          Loading workspace entities…
        </p>
      ) : options.isError ? (
        <div className="flex items-center gap-2" role="alert">
          <p className="text-caption text-foreground">
            Workspace entities could not be loaded.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void options.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : (
        <>
          <fieldset
            disabled={disabled}
            className="max-h-52 overflow-y-auto rounded-xl border border-hairline bg-surface-recessed p-2 scrollbar-subtle"
          >
            <legend className="sr-only">Available workspace entities</legend>
            {filtered.length === 0 ? (
              <p className="px-1 py-2 text-caption text-subtle-foreground">
                {(options.data ?? []).length === 0 &&
                !options.hasNextPage &&
                !term
                  ? "No observations or connections exist in this workspace yet."
                  : term && !searchComplete
                    ? "No loaded entities match this filter yet; searching all workspace entities."
                    : "No entities match this filter."}
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {filtered.map((option) => {
                  const key = refKey(option.ref);
                  const checked = selectedKeys.has(key);
                  const id = `${idPrefix}-${option.ref.type}-${option.ref.id}`;
                  return (
                    <li key={key}>
                      <label
                        htmlFor={id}
                        className="flex cursor-pointer items-start gap-2 rounded-lg px-1.5 py-1.5 hover:bg-surface-hover"
                      >
                        <input
                          id={id}
                          type="checkbox"
                          checked={checked}
                          disabled={
                            disabled || (!checked && selected.length >= max)
                          }
                          onChange={(event) =>
                            toggle(option.ref, event.target.checked)
                          }
                          className="mt-1 size-3.5 accent-foreground"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-ui-sm text-foreground">
                              {option.title}
                            </span>
                            <Badge tone="outline">
                              {humanizeToken(option.kind)}
                            </Badge>
                            {option.archived ? (
                              <Badge tone="neutral">Archived</Badge>
                            ) : null}
                          </span>
                          <span className="line-clamp-1 block text-caption text-subtle-foreground">
                            {option.ref.type === "observation"
                              ? "Observation"
                              : "Connection"}
                            {" · "}
                            {option.safeSummary}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </fieldset>
          {options.isFetchNextPageError ? (
            <div className="flex items-center gap-2" role="alert">
              <p className="text-caption text-foreground">
                More workspace entities could not be loaded.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => options.fetchNextPage()}
              >
                Retry
              </Button>
            </div>
          ) : options.hasNextPage ? (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={options.isFetchingNextPage}
                onClick={() => options.fetchNextPage()}
              >
                {options.isFetchingNextPage
                  ? "Loading more entities…"
                  : "Load more entities"}
              </Button>
              <span
                role="status"
                className="text-caption text-subtle-foreground"
              >
                {options.isFetchingNextPage
                  ? "Loading more workspace entities…"
                  : `Loaded ${(options.data ?? []).length} entities`}
              </span>
            </div>
          ) : (options.data ?? []).length > 0 ? (
            <p
              className="text-caption text-subtle-foreground"
              data-testid={`${idPrefix}-entity-picker-end`}
            >
              All workspace entities loaded ({options.data?.length ?? 0}).
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
