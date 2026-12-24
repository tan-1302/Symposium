/**
 * Immutable authentication context captured for a single protected operation.
 *
 * Every request dispatched by a context-bound HttpClient validates this object
 * immediately before dispatch, after headers arrive, while consuming response
 * bodies, before retries and before returning results. A context becomes
 * inactive when the authenticated actor/workspace/session is superseded, even
 * if the underlying transport ignores AbortSignal cancellation.
 */
import { SymposiumError } from "@/domain/contracts";

export interface BoundAuthContext {
  /** Session epoch for the authenticated actor/workspace scope. */
  readonly sessionEpoch: number;
  /** Monotonic generation incremented when outstanding operations are invalidated. */
  readonly contextGeneration: number;
  readonly userId: string;
  readonly workspaceId: string;
  readonly lifecycle: "authenticated";
  /** Cancellation scope aborted when this context is superseded. */
  readonly signal: AbortSignal;
  /** Authoritative live check against the current auth state. */
  readonly isActive: () => boolean;
  /** Auth operation sequence that was current when this context was created. */
  readonly createdAtAuthOperationSeq: number;
}

export function authContextSupersededError(): SymposiumError {
  return new SymposiumError(
    "forbidden",
    "This operation belongs to a session that is no longer active.",
  );
}
