/**
 * Reusable server-side authorization helpers for future graph, research, notes
 * and checklist services. Actor and workspace always come from the verified
 * session-derived context; client-supplied ids are only ever checked against
 * that context, never trusted.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { parseContract, SymposiumError, uuidSchema } from "@/domain/contracts";
import type {
  SessionContext,
  WorkspaceRole,
} from "@/domain/identity";
import { toSymposiumError } from "@/server/database/errors";
import { assertServerOnly } from "@/server/config";

export interface WorkspacePermissions {
  readonly canRead: boolean;
  readonly canWrite: boolean;
  readonly canArchive: boolean;
  readonly canRevealOwnResearch: boolean;
  readonly canManageWorkspace: boolean;
}

export interface AuthorizedRequestContext {
  readonly session: SessionContext;
  readonly userId: string;
  readonly workspaceId: string;
  readonly role: WorkspaceRole;
  readonly permissions: WorkspacePermissions;
}

export type Permission = keyof WorkspacePermissions;

export function permissionsForRole(role: WorkspaceRole): WorkspacePermissions {
  switch (role) {
    case "owner":
      return {
        canRead: true,
        canWrite: true,
        canArchive: true,
        canRevealOwnResearch: true,
        canManageWorkspace: true,
      };
    case "admin":
      return {
        canRead: true,
        canWrite: true,
        canArchive: true,
        canRevealOwnResearch: true,
        canManageWorkspace: false,
      };
    case "member":
      return {
        canRead: true,
        canWrite: true,
        canArchive: true,
        canRevealOwnResearch: true,
        canManageWorkspace: false,
      };
  }
}

export function createAuthorizedContext(
  session: SessionContext,
): AuthorizedRequestContext {
  return {
    session,
    userId: session.session.userId,
    workspaceId: session.session.workspaceId,
    role: session.session.role,
    permissions: permissionsForRole(session.session.role),
  };
}

export function requirePermission(
  context: AuthorizedRequestContext,
  permission: Permission,
): void {
  if (!context.permissions[permission]) {
    throw new SymposiumError(
      "forbidden",
      "You are not allowed to perform this action.",
    );
  }
}

/**
 * Resolve the authorized workspace. A caller-supplied workspace id is never
 * trusted; a mismatch is reported as not-found (other-workspace semantics).
 */
export function resolveAuthorizedWorkspace(
  context: AuthorizedRequestContext,
  requestedWorkspaceId?: string | null,
): string {
  if (requestedWorkspaceId === undefined || requestedWorkspaceId === null) {
    return context.workspaceId;
  }
  const requested = parseContract(uuidSchema, requestedWorkspaceId, "workspace id");
  if (requested !== context.workspaceId) {
    throw new SymposiumError("not_found", "The requested record was not found.");
  }
  return context.workspaceId;
}

export type EntityTable = "observations" | "connections" | "research_entries";

interface EntityAccessRow {
  readonly id: string;
  readonly workspace_id: string;
}

/**
 * Verify an entity exists inside the authorized workspace using the user-scoped
 * Supabase client (RLS remains the final enforcement). Another user's or
 * workspace's entity is indistinguishable from absent.
 */
export async function requireEntityAccess(
  supabase: SupabaseClient,
  context: AuthorizedRequestContext,
  table: EntityTable,
  entityId: string,
): Promise<EntityAccessRow> {
  assertServerOnly("requireEntityAccess");
  requirePermission(context, "canRead");
  const id = parseContract(uuidSchema, entityId, "entity id");

  const { data, error } = await supabase
    .from(table)
    .select("id, workspace_id")
    .eq("id", id)
    .eq("workspace_id", context.workspaceId)
    .maybeSingle();

  if (error) throw toSymposiumError(error);
  const row = data as EntityAccessRow | null;
  if (!row) {
    throw new SymposiumError("not_found", "The requested record was not found.");
  }
  return row;
}

export function requireObservationAccess(
  supabase: SupabaseClient,
  context: AuthorizedRequestContext,
  observationId: string,
): Promise<EntityAccessRow> {
  return requireEntityAccess(supabase, context, "observations", observationId);
}

export function requireConnectionAccess(
  supabase: SupabaseClient,
  context: AuthorizedRequestContext,
  connectionId: string,
): Promise<EntityAccessRow> {
  return requireEntityAccess(supabase, context, "connections", connectionId);
}

export function requireResearchEntryAccess(
  supabase: SupabaseClient,
  context: AuthorizedRequestContext,
  entryId: string,
): Promise<EntityAccessRow> {
  return requireEntityAccess(supabase, context, "research_entries", entryId);
}