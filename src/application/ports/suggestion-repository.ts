/**
 * FE-07 deterministic simulated suggestion port (C05 `suggestions.*`, D08).
 *
 * Suggestions are optional, safe-metadata-only candidates. Acceptance is the
 * only operation that creates a canonical Self-String; rejection never mutates
 * graph data.
 */
import type { MutationOptions, UUID } from "@/domain/contracts";
import type {
  AcceptSuggestionInput,
  GenerateSuggestionsInput,
  RejectSuggestionInput,
  Suggestion,
  SuggestionAcceptance,
  SuggestionState,
} from "@/domain/suggestions";

export interface SuggestionFilter {
  readonly state?: SuggestionState;
  readonly sourceObservationId?: UUID;
}

export interface SuggestionRepository {
  listSuggestions(
    filter?: SuggestionFilter,
    signal?: AbortSignal,
  ): Promise<Suggestion[]>;
  generateSuggestions(
    input: GenerateSuggestionsInput,
    options: MutationOptions,
  ): Promise<Suggestion[]>;
  acceptSuggestion(
    id: UUID,
    input: AcceptSuggestionInput,
    options: MutationOptions,
  ): Promise<SuggestionAcceptance>;
  rejectSuggestion(
    id: UUID,
    input: RejectSuggestionInput,
    signal?: AbortSignal,
  ): Promise<Suggestion>;
}
