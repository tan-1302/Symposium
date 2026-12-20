"use client";

import * as React from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { isSymposiumError, toUserMessage } from "@/domain/contracts";
import type { GraphNodeDTO, LinkStyle } from "@/domain/graph";
import type { Suggestion } from "@/domain/suggestions";
import { LinkStyleField } from "@/features/knowledge/components/link-style-field";
import {
  useSuggestionMutations,
  useSuggestions,
} from "@/features/playground/queries/use-suggestions";
import { useGraphSelection } from "@/features/playground/state/graph-selection-store";

function errorMessage(error: unknown): string {
  return isSymposiumError(error) ? error.message : toUserMessage(error);
}

function SuggestionCard({
  suggestion,
  nodes,
}: {
  suggestion: Suggestion;
  nodes: readonly GraphNodeDTO[];
}) {
  const mutations = useSuggestionMutations();
  const [title, setTitle] = React.useState(suggestion.proposedTitle ?? "");
  const [rationale, setRationale] = React.useState(suggestion.proposedRationale);
  const [style, setStyle] = React.useState<LinkStyle>(suggestion.proposedStyle);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const titleOf = (id: string) =>
    nodes.find((node) => node.id === id)?.title ?? "Unavailable observation";

  const accept = async () => {
    setError(null);
    setNotice(null);
    if (rationale.trim().length === 0) {
      setError("Add a personal rationale before accepting.");
      return;
    }
    try {
      await mutations.acceptSuggestion.mutateAsync({
        id: suggestion.id,
        input: {
          expectedVersion: suggestion.version,
          title: title.trim().length > 0 ? title.trim() : null,
          rationale: rationale.trim(),
          style,
        },
        idempotencyKey: `suggestion.accept:${suggestion.id}`,
      });
      setNotice("Accepted. One canonical Self-String was created.");
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const reject = async () => {
    setError(null);
    setNotice(null);
    try {
      await mutations.rejectSuggestion.mutateAsync({
        id: suggestion.id,
        input: { expectedVersion: suggestion.version },
      });
      setNotice("Rejected. No graph data was changed.");
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const stateTone =
    suggestion.state === "accepted"
      ? "solid"
      : suggestion.state === "rejected"
        ? "outline"
        : "neutral";

  return (
    <article
      className="glass-inset rounded-2xl p-3.5"
      data-testid={`suggestion-card-${suggestion.id}`}
      data-suggestion-state={suggestion.state}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-ui-sm font-medium text-foreground">
            <span className="block truncate">{titleOf(suggestion.sourceObservationId)}</span>
            <span className="label-mono block py-0.5 text-subtle-foreground">→</span>
            <span className="block truncate">{titleOf(suggestion.targetObservationId)}</span>
          </p>
        </div>
        <Badge tone={stateTone} className="shrink-0">
          {suggestion.state}
        </Badge>
      </div>

      <p className="label-mono mt-2 text-[10px] text-subtle-foreground">
        {suggestion.provenance.label}
      </p>
      <p className="mt-1 text-caption leading-relaxed text-muted-foreground">
        {suggestion.evidence.summary}
      </p>
      <div className="mt-2 flex flex-wrap gap-1">
        {suggestion.evidence.sharedTerms.map((term) => (
          <Badge key={term} tone="outline">
            {term}
          </Badge>
        ))}
      </div>

      {suggestion.state === "pending" ? (
        <div className="mt-3 space-y-2">
          <div>
            <label
              className="label-mono block pb-1 text-subtle-foreground"
              htmlFor={`suggestion-title-${suggestion.id}`}
            >
              Optional label
            </label>
            <Input
              id={`suggestion-title-${suggestion.id}`}
              value={title}
              maxLength={180}
              placeholder="Optional personal label"
              className="h-10"
              data-testid={`suggestion-title-${suggestion.id}`}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div>
            <label
              className="label-mono block pb-1 text-subtle-foreground"
              htmlFor={`suggestion-rationale-${suggestion.id}`}
            >
              Personal rationale
            </label>
            <Textarea
              id={`suggestion-rationale-${suggestion.id}`}
              value={rationale}
              maxLength={10_000}
              className="min-h-[96px]"
              data-testid={`suggestion-rationale-${suggestion.id}`}
              onChange={(event) => setRationale(event.target.value)}
            />
          </div>
          <LinkStyleField style={style} onChange={setStyle} disabled={mutations.acceptSuggestion.isPending} />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid={`suggestion-accept-${suggestion.id}`}
              disabled={
                mutations.acceptSuggestion.isPending ||
                rationale.trim().length === 0
              }
              onClick={() => void accept()}
            >
              Accept as Self-String
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid={`suggestion-reject-${suggestion.id}`}
              disabled={mutations.rejectSuggestion.isPending}
              onClick={() => void reject()}
            >
              Reject
            </Button>
          </div>
        </div>
      ) : suggestion.state === "accepted" && suggestion.acceptedConnectionId ? (
        <div className="mt-3">
          <Link
            href={`/connections/${suggestion.acceptedConnectionId}`}
            className="glass glass-interactive inline-flex h-10 items-center rounded-full px-3.5 text-ui-sm text-foreground outline-none focus-ring"
          >
            Open created Self-String
          </Link>
        </div>
      ) : (
        <p className="mt-3 text-caption text-muted-foreground">
          Rejected suggestions never create or modify relationships.
        </p>
      )}

      {notice ? (
        <p role="status" className="mt-2 text-caption text-muted-foreground">{notice}</p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-caption text-foreground">{error}</p>
      ) : null}
    </article>
  );
}

interface SuggestionsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodes: readonly GraphNodeDTO[];
}

/**
 * Optional deterministic simulated suggestions. Nothing is created on load or
 * generation; only an explicit per-card Accept persists a canonical Self-String.
 */
export function SuggestionsSheet({
  open,
  onOpenChange,
  nodes,
}: SuggestionsSheetProps) {
  const suggestions = useSuggestions();
  const mutations = useSuggestionMutations();
  const selection = useGraphSelection();
  const selectedNodeId =
    selection?.type === "node" ? selection.entityId : null;
  const selectedNode = selectedNodeId
    ? nodes.find((node) => node.id === selectedNodeId)
    : null;
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const generate = async () => {
    if (!selectedNodeId) return;
    setNotice(null);
    setError(null);
    try {
      const created = await mutations.generateSuggestions.mutateAsync({
        input: { sourceObservationId: selectedNodeId, limit: 5 },
        idempotencyKey: crypto.randomUUID(),
      });
      setNotice(
        created.length > 0
          ? `Generated ${created.length} simulated ${created.length === 1 ? "candidate" : "candidates"}. Nothing was added to the graph.`
          : "No new safe lexical candidates for this node.",
      );
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const pendingCount = (suggestions.data ?? []).filter(
    (item) => item.state === "pending",
  ).length;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-[420px] overflow-y-auto" data-testid="suggestions-sheet">
        <SheetHeader>
          <SheetTitle>
            Suggestions{" "}
            {pendingCount > 0 ? (
              <Badge tone="outline" className="ml-1 align-middle">
                {pendingCount} pending
              </Badge>
            ) : null}
          </SheetTitle>
          <SheetDescription>
            Simulated lexical candidates from local safe metadata only (title, safe
            summary, dimension, tags). No AI provider, no automatic relationships, and
            nothing is persisted until you accept.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 px-5 pb-6">
          <div className="glass-inset rounded-2xl p-3.5">
            <p className="text-ui-sm text-foreground">
              {selectedNode
                ? `Selected node: ${selectedNode.title}`
                : "Select a node in the graph to generate lexical candidates for it."}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-2"
              data-testid="suggestions-generate-button"
              disabled={!selectedNodeId || mutations.generateSuggestions.isPending}
              onClick={() => void generate()}
            >
              {mutations.generateSuggestions.isPending
                ? "Generating…"
                : "Suggest lexical links for selected node"}
            </Button>
            {notice ? (
              <p role="status" className="mt-2 text-caption text-muted-foreground">{notice}</p>
            ) : null}
            {error ? (
              <p role="alert" className="mt-2 text-caption text-foreground">{error}</p>
            ) : null}
          </div>

          {suggestions.isPending ? (
            <p className="text-ui-sm text-muted-foreground">Loading suggestions…</p>
          ) : suggestions.isError ? (
            <p role="alert" className="text-ui-sm text-muted-foreground">
              {errorMessage(suggestions.error)}
            </p>
          ) : (suggestions.data ?? []).length === 0 ? (
            <p className="text-ui-sm leading-relaxed text-muted-foreground">
              No simulated suggestions yet. Select an observation and generate
              candidates; rejecting one does not mutate the graph.
            </p>
          ) : (
            <div className="space-y-3">
              {(suggestions.data ?? []).map((suggestion) => (
                <SuggestionCard
                  key={`${suggestion.id}:${suggestion.version}`}
                  suggestion={suggestion}
                  nodes={nodes}
                />
              ))}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
