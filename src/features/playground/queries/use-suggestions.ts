"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type {
  AcceptSuggestionInput,
  GenerateSuggestionsInput,
  RejectSuggestionInput,
  Suggestion,
} from "@/domain/suggestions";
import { invalidateKnowledgeState } from "@/features/knowledge/queries/knowledge-queries";

export const suggestionsKey = (workspaceId: string, userId: string) =>
  ["suggestions", workspaceId, userId] as const;

export function useSuggestions() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<Suggestion[]>({
    queryKey: suggestionsKey(session.workspaceId, session.userId),
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.knowledge.listSuggestions({}, signal);
    },
  });
}

export function useSuggestionMutations() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  const key = suggestionsKey(session.workspaceId, session.userId);
  const invalidateSuggestions = () =>
    queryClient.invalidateQueries({ queryKey: key });

  const generateSuggestions = useMutation({
    mutationFn: (variables: {
      input: GenerateSuggestionsInput;
      idempotencyKey: string;
    }) =>
      runtime.knowledge.generateSuggestions(variables.input, {
        idempotencyKey: variables.idempotencyKey,
      }),
    onSuccess: invalidateSuggestions,
  });

  const acceptSuggestion = useMutation({
    mutationFn: (variables: {
      id: string;
      input: AcceptSuggestionInput;
      idempotencyKey?: string;
    }) =>
      runtime.knowledge.acceptSuggestion(variables.id, variables.input, {
        idempotencyKey:
          variables.idempotencyKey ?? `suggestion.accept:${variables.id}`,
      }),
    onSuccess: async () => {
      await Promise.all([
        invalidateSuggestions(),
        invalidateKnowledgeState(queryClient),
      ]);
    },
  });

  const rejectSuggestion = useMutation({
    mutationFn: (variables: { id: string; input: RejectSuggestionInput }) =>
      runtime.knowledge.rejectSuggestion(variables.id, variables.input),
    onSuccess: invalidateSuggestions,
  });

  return { generateSuggestions, acceptSuggestion, rejectSuggestion };
}
