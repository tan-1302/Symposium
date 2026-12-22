"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { toUserMessage, humanizeToken } from "@/domain/contracts";
import {
  getObservationKindLabel,
  getRelationshipKindLabel,
  type KnowledgeSearchResult,
} from "@/domain/graph";

import { useDebouncedValue } from "@/features/knowledge/hooks/use-debounced-value";
import { useKnowledgeSearch } from "@/features/knowledge/queries/knowledge-queries";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";

function kindLabel(result: KnowledgeSearchResult): string {
  return result.type === "node"
    ? getObservationKindLabel(result.kind as "observation" | "self-observation")
    : getRelationshipKindLabel(result.kind as "connection" | "self-string");
}

/**
 * Local workspace search over safe graph metadata. It never queries raw
 * personal context, revisions or Stage 2 content, and the search text is not
 * written to the URL or any store.
 */
export function CommandSearch() {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [value, setValue] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);

  const debounced = useDebouncedValue(value, 220);
  const results = useKnowledgeSearch(debounced);
  const router = useRouter();
  const setSelection = useGraphSelectionStore((state) => state.setSelection);
  const requestFocus = useKnowledgeEditorStore((state) => state.requestFocus);

  const trimmed = value.trim();
  const items = results.data ?? [];
  const showPanel = open && trimmed.length >= 2;

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() !== "k") return;

      event.preventDefault();
      setOpen(true);
      inputRef.current?.focus();
      inputRef.current?.select();
    }

    function onPointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, []);

  function choose(result: KnowledgeSearchResult) {
    if (result.type === "node") {
      setSelection({
        type: "node",
        entityId: result.id,
        entityKind: result.kind as "observation" | "self-observation",
      });
      requestFocus(result.id);
    } else {
      setSelection({
        type: "edge",
        relationshipId: result.id,
        relationshipKind: result.kind as "connection" | "self-string",
      });
      requestFocus(result.id);
    }
    setOpen(false);
    router.push("/playground");
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      if (items.length === 0) return;
      setActiveIndex((current) => (current + 1) % items.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length === 0) return;
      setActiveIndex((current) =>
        current <= 0 ? items.length - 1 : current - 1,
      );
      return;
    }
    if (event.key === "Enter") {
      const result = items[activeIndex] ?? (items.length === 1 ? items[0] : null);
      if (result) {
        event.preventDefault();
        choose(result);
      }
    }
  }

  return (
    <div ref={containerRef} className="relative w-full max-w-[480px]">
      <Search
        aria-hidden="true"
        strokeWidth={1.75}
        className="pointer-events-none absolute top-1/2 left-4 z-10 size-5 -translate-y-1/2 text-subtle-foreground"
      />
      <Input
        ref={inputRef}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setActiveIndex(-1);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onInputKeyDown}
        type="search"
        placeholder="Search workspace"
        aria-label="Search workspace"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls="workspace-search-results"
        aria-autocomplete="list"
        aria-activedescendant={
          activeIndex >= 0 ? `workspace-search-option-${activeIndex}` : undefined
        }
        autoComplete="off"
        spellCheck={false}
        className="h-12 pr-16 pl-12 [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? null : (
        <Kbd
          aria-hidden="true"
          className="absolute top-1/2 right-3 -translate-y-1/2"
        >
          ⌘K
        </Kbd>
      )}

      {showPanel ? (
        <div className="glass-floating motion-pop-enter absolute top-14 left-0 z-50 w-[460px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-3xl">
          <div
            id="workspace-search-results"
            role="listbox"
            aria-label="Workspace search results"
            className="scrollbar-subtle max-h-[420px] overflow-y-auto"
          >
            {results.isPending ? (
              <p
                role="status"
                className="flex items-center gap-2.5 px-4 py-4 text-ui-sm text-muted-foreground"
              >
                <LoaderCircle
                  className="size-5 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                Searching safe metadata…
              </p>
            ) : results.isError ? (
              <p role="alert" className="px-4 py-4 text-ui-sm text-foreground">
                {toUserMessage(results.error)}
              </p>
            ) : items.length === 0 ? (
              <p className="px-4 py-4 text-ui-sm leading-relaxed text-muted-foreground">
                No safe matches for “{trimmed}”. Titles, safe summaries,
                dimensions, tags and kinds are searched.
              </p>
            ) : (
              items.map((result, index) => (
                <button
                  key={`${result.type}:${result.id}`}
                  id={`workspace-search-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  onClick={() => choose(result)}
                  className={`flex w-full flex-col gap-1.5 border-b border-hairline px-4 py-3 text-left outline-none last:border-b-0 focus-ring ${
                    index === activeIndex ? "bg-surface-hover/60" : ""
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-ui text-foreground">
                      {result.title}
                    </span>
                    <Badge tone="outline">{kindLabel(result)}</Badge>
                  </span>
                  <span className="flex items-center gap-2 text-caption text-subtle-foreground">
                    {result.dimension ? (
                      <span className="label-mono">
                        {humanizeToken(result.dimension)}
                      </span>
                    ) : null}
                    {result.tags.slice(0, 3).map((tag) => (
                      <span key={tag} className="label-mono">
                        #{tag}
                      </span>
                    ))}
                    <span className="numeric ml-auto shrink-0">
                      {result.matchedFields.join(" · ")}
                    </span>
                  </span>
                  {result.safeSummary ? (
                    <span className="line-clamp-2 text-ui-sm leading-relaxed text-muted-foreground">
                      {result.safeSummary}
                    </span>
                  ) : null}
                </button>
              ))
            )}
          </div>
          <p className="border-t border-hairline px-4 py-2 text-caption text-subtle-foreground">
            ↑↓ move · Enter focus in Playground · Esc close
          </p>
        </div>
      ) : null}
    </div>
  );
}
