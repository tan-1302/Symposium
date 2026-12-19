#!/usr/bin/env node
/**
 * BE-01 database ↔ domain mapping verification.
 *
 * Proves that the shared C03 field maps in `src/domain/database-mapping.ts` still
 * describe the physical schema, that the closed vocabulary values are accepted by
 * the database, that every safe projection emits exactly the documented DTO key
 * set, that the committed generated types describe only the migration-defined
 * schema (no test-extension artifacts), and that the FE-03B
 * `GraphManagementRepository` contracts remain structurally supported by the
 * physical schema (concurrency/archive columns, update constraints, atomic
 * membership guards, archive preservation tables and safe search columns).
 *
 * Usage: node scripts/db/verify-mapping.mjs
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { queryJson, queryValue } from "./psql.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");

const results = [];
const record = (name, ok, detail = "") => results.push({ name, ok, detail });

function extractObject(source, exportName) {
  const start = source.indexOf(`export const ${exportName} = {`);
  if (start === -1) {
    throw new Error(`Mapping export '${exportName}' not found`);
  }
  const end = source.indexOf("} as const;", start);
  const body = source.slice(start, end);
  const entries = [...body.matchAll(/(\w+):\s*"([^"]+)"/g)].map((match) => [
    match[1],
    match[2],
  ]);
  return Object.fromEntries(entries);
}

function extractValues(source, exportName) {
  const start = source.indexOf(`export const ${exportName} = {`);
  const end = source.indexOf("} as const", start);
  const body = source.slice(start, end);
  return [...body.matchAll(/:\s*"([^"]+)"/g)].map((match) => match[1]);
}

async function columnsOf(schema, table) {
  const rows = await queryJson(`
    select coalesce(jsonb_agg(column_name), '[]'::jsonb)
      from information_schema.columns
     where table_schema = '${schema}' and table_name = '${table}';`);
  return new Set(rows);
}

async function verifyFieldMap(label, schema, table, fieldMap) {
  const columns = await columnsOf(schema, table);
  const joinValues = new Set(["connection_members", "graph_layout_positions"]);
  const missing = Object.values(fieldMap).filter(
    (mapped) => !joinValues.has(mapped) && !columns.has(mapped),
  );

  record(
    `${label}: every mapped field exists as a column`,
    missing.length === 0,
    missing.length === 0
      ? `${columns.size} columns`
      : `missing ${missing.join(", ")}`,
  );
}

async function verifyVocabulary(mapping) {
  const observationKinds = extractValues(mapping, "databaseObservationKindByKind");
  const connectionKinds = extractValues(mapping, "databaseConnectionKindByKind");

  const definition = await queryValue(`
    select string_agg(pg_get_constraintdef(oid), ';' order by conname)
      from pg_constraint
     where conname in ('observations_kind_check', 'connections_kind_check');`);

  const allValues = [...observationKinds, ...connectionKinds];
  const missingKinds = allValues.filter((value) => !definition.includes(`'${value}'`));

  record(
    "closed vocabularies: every mapped DB kind value is accepted by a check constraint",
    missingKinds.length === 0,
    missingKinds.length === 0
      ? allValues.join(", ")
      : `missing ${missingKinds.join(", ")}`,
  );
}

async function verifyTenantForeignKeys() {
  const constraints = await queryJson(`
    select coalesce(jsonb_agg(conname order by conname), '[]'::jsonb)
      from pg_constraint
     where conname in (
       'connection_members_connection_fk',
       'connection_members_observation_fk',
       'connection_revisions_entity_fk',
       'graph_layout_positions_observation_fk',
       'observation_revisions_entity_fk',
       'observations_id_tenant_key',
       'research_entries_observation_fk');`);

  const required = [
    "connection_members_connection_fk",
    "connection_members_observation_fk",
    "connection_revisions_entity_fk",
    "graph_layout_positions_observation_fk",
    "observation_revisions_entity_fk",
    "observations_id_tenant_key",
    "research_entries_observation_fk",
  ];

  const missing = required.filter((name) => !constraints.includes(name));
  record(
    "composite tenant keys and foreign keys are present",
    missing.length === 0,
    missing.length === 0
      ? `${required.length} constraints`
      : `missing ${missing.join(", ")}`,
  );
}

const OWNER_CLAIMS =
  `set request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';\n`;

async function keysOf(dtoExpression, asOwner = false) {
  return queryJson(`
    ${asOwner ? OWNER_CLAIMS : ""}
    select coalesce(jsonb_agg(key order by key), '[]'::jsonb)
      from jsonb_object_keys(${dtoExpression}) as key;`);
}

async function verifyDtoKeySets() {
  const formalObservationKeys = await keysOf(`
    private.observation_dto(
      (select o from public.observations o
        where o.workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
          and o.id = '10000000-0000-4000-8000-000000000001'))`);

  const selfObservationKeys = await keysOf(`
    private.observation_dto(
      (select o from public.observations o
        where o.workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
          and o.id = '10000000-0000-4000-8000-000000000011'))`);

  const selfStringKeys = await keysOf(`
    private.connection_dto(
      (select c from public.connections c
        where c.workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
          and c.id = '30000000-0000-4000-8000-000000000001'))`);

  const structuredKeys = await keysOf(`
    private.connection_dto(
      (select c from public.connections c
        where c.workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
          and c.id = '20000000-0000-4000-8000-000000000001'))`);

  const layoutKeys = await keysOf(`
    private.layout_dto(
      (select l from public.graph_layouts l
        where l.workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
          and l.view_key = 'canvas'))`);

  const learningKeys = await keysOf(
    `api.get_learning('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
                      '10000000-0000-4000-8000-000000000001')`,
    true,
  );

  const expected = {
    formalObservation: [
      "activeRevisionId", "createdAt", "dimension", "id", "kind", "origin",
      "safeSummary", "status", "tags", "title", "updatedAt", "version",
    ],
    selfObservation: [
      "activeRevisionId", "createdAt", "dimension", "id", "kind", "origin",
      "rawContext", "safeSummary", "status", "tags", "title", "updatedAt", "version",
    ],
    selfString: [
      "activeRevisionId", "createdAt", "id", "kind", "memberIds", "rationale",
      "safeSummary", "status", "style", "title", "updatedAt", "version",
    ],
    structuredConnection: [
      "activeRevisionId", "createdAt", "id", "kind", "memberIds",
      "safeSummary", "status", "title", "updatedAt", "version",
    ],
    layout: ["id", "positions", "updatedAt", "version", "viewKey", "viewport"],
    learning: ["revisionId", "sources", "stage1", "stage2"],
  };

  record(
    "formal observation projection emits exactly the C03 keys",
    JSON.stringify(formalObservationKeys) === JSON.stringify(expected.formalObservation),
    JSON.stringify(formalObservationKeys),
  );

  record(
    "self-observation projection adds rawContext and nothing else",
    JSON.stringify(selfObservationKeys) === JSON.stringify(expected.selfObservation),
    JSON.stringify(selfObservationKeys),
  );

  record(
    "Self-String projection emits exactly the C03 relationship keys",
    JSON.stringify(selfStringKeys) === JSON.stringify(expected.selfString),
    JSON.stringify(selfStringKeys),
  );

  record(
    "structured Connection projection omits the personal-only fields",
    JSON.stringify(structuredKeys) === JSON.stringify(expected.structuredConnection),
    JSON.stringify(structuredKeys),
  );

  record(
    "layout projection emits exactly the C03 layout keys",
    JSON.stringify(layoutKeys) === JSON.stringify(expected.layout),
    JSON.stringify(layoutKeys),
  );

  record(
    "learning projection emits exactly the C03 learning keys",
    JSON.stringify(learningKeys) === JSON.stringify(expected.learning),
    JSON.stringify(learningKeys),
  );
}

async function verifyNoStage2Leak() {
  const locked = await queryValue(`
    ${OWNER_CLAIMS}
    select api.get_learning('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
                            '10000000-0000-4000-8000-000000000001')::text;`);

  record(
    "locked learning projection carries no Stage 2 or post-reveal canary",
    !locked.includes("STAGE2_CANARY_DO_NOT_LEAK") &&
      !locked.includes("POST_REVEAL_SOURCE_CANARY"),
    `${locked.length} bytes`,
  );
}

/**
 * Split the generated `Database` type into its top-level schema blocks by brace
 * depth (string/comment aware). Function names that legitimately appear inside
 * e.g. `graph_api` can then never be confused with an `api`-schema leak, and a
 * real `api`/`private` schema block is detected precisely.
 */
function collectGeneratedSchemas(source) {
  const marker = "export type Database = {";
  const start = source.indexOf(marker);
  const schemas = new Map();
  if (start === -1) return schemas;

  let depth = 0;
  let index = start;
  let current = null;

  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];

    if (char === "/" && next === "/") {
      const end = source.indexOf("\n", index);
      index = end === -1 ? source.length : end + 1;
      continue;
    }
    if (char === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);
      index = end === -1 ? source.length : end + 2;
      continue;
    }
    if (char === '"') {
      let cursor = index + 1;
      while (cursor < source.length) {
        if (source[cursor] === "\\") {
          cursor += 2;
          continue;
        }
        if (source[cursor] === '"') break;
        cursor += 1;
      }
      index = cursor + 1;
      continue;
    }
    if (char === "{") {
      depth += 1;
      if (depth === 2) {
        const before = source.slice(Math.max(0, index - 80), index);
        const match = /"([A-Za-z_][A-Za-z0-9_]*)":\s*$/.exec(before);
        current = match ? { name: match[1], bodyStart: index } : null;
      }
      index += 1;
      continue;
    }
    if (char === "}") {
      if (depth === 2 && current) {
        schemas.set(current.name, source.slice(current.bodyStart, index + 1));
        current = null;
      }
      depth -= 1;
      // Stop at the end of `export type Database = { … }` so `Constants` (which
      // repeats the schema keys for enum constants) can never overwrite a block.
      if (depth === 0) break;
      index += 1;
      continue;
    }
    index += 1;
  }

  return schemas;
}

/**
 * The exact schema set the committed types may describe: the Supabase default
 * `graphql_public`, the RLS-protected `public` tables and the three deliberately
 * narrow exposed RPC surfaces. `api` and `private` must never appear.
 */
const EXPECTED_GENERATED_SCHEMAS = [
  "auth_api",
  "graph_api",
  "graphql_public",
  "public",
  "research_api",
  "workspace_api",
];

/** BE-05 narrow exposed workspace RPCs (notes, checklists, collections, attachments). */
const EXPECTED_WORKSPACE_API_WRAPPERS = [
  "archive_checklist",
  "archive_checklist_item",
  "archive_collection",
  "archive_note",
  "complete_attachment_cleanup",
  "create_attachment_intent",
  "create_checklist",
  "create_checklist_item",
  "create_collection",
  "create_note",
  "fail_attachment",
  "finalize_attachment",
  "get_attachment_content",
  "get_checklist",
  "get_collection",
  "get_note",
  "list_activity",
  "list_attachment_cleanup",
  "list_attachments",
  "list_checklists",
  "list_collections",
  "list_notes",
  "prepare_attachment_finalize",
  "remove_attachment",
  "reorder_checklist_items",
  "set_collection_members",
  "update_checklist",
  "update_checklist_item",
  "update_collection",
  "update_note",
];

/** Wrappers BE-04 exposes through the narrow `research_api` schema. */
const EXPECTED_RESEARCH_API_WRAPPERS = [
  "create_research_entry",
  "create_source",
  "delete_research_entry",
  "get_learning",
  "get_learning_revision",
  "link_source",
  "list_research_entries",
  "list_research_revisions",
  "list_sources",
  "resolve_research_creation",
  "reveal_learning",
  "unlink_source",
  "update_research_entry",
];

/** Internal research publication must never be reachable through PostgREST. */
const FORBIDDEN_EXPOSED_FUNCTIONS = [
  "publish_research_revision",
  "assert_research_stage",
  "assert_rich_blocks",
  "research_stage_source_ids",
];

/** Wrappers BE-03 exposes through the narrow `graph_api` schema. */
const EXPECTED_GRAPH_API_WRAPPERS = [
  "archive_connection",
  "archive_observation",
  "create_cluster",
  "create_connection",
  "create_observation",
  "get_clusters",
  "get_connection",
  "get_graph_snapshot",
  "get_layout",
  "get_observation",
  "patch_layout",
  "preview_archive",
  "search_knowledge",
  "update_cluster",
  "update_connection",
  "update_observation",
];

/** Functions that must never appear in the exposed `graph_api` surface. */
const FORBIDDEN_GRAPH_API_FUNCTIONS = [
  "bootstrap_account",
  "create_research_entry",
  "delete_research_entry",
  "get_learning",
  "get_session_context",
  "reveal_learning",
  "update_research_entry",
];

async function verifyGeneratedTypes() {
  const source = await readFile(
    path.join(repoRoot, "src", "server", "database", "types.generated.ts"),
    "utf8",
  );

  // Test-only extensions (pgtap, dblink) are installed into `public` by the test
  // files; they must never leak into the committed type artifact.
  const artifacts = ["dblink", "pgtap", "has_table(", "results_eq("].filter(
    (needle) => source.includes(needle),
  );

  const schemas = collectGeneratedSchemas(source);
  const schemaNames = [...schemas.keys()].sort();
  const schemasExact =
    JSON.stringify(schemaNames) === JSON.stringify(EXPECTED_GENERATED_SCHEMAS);
  const leakedUnexposedSchemas = ["api", "private"].filter((name) =>
    schemas.has(name),
  );

  const publicBody = schemas.get("public") ?? "";
  const authBody = schemas.get("auth_api") ?? "";
  const graphBody = schemas.get("graph_api") ?? "";
  const researchBody = schemas.get("research_api") ?? "";

  const describesObservations = /"observations":\s*\{/.test(publicBody);
  const authFunctions = ["bootstrap_account", "get_session_context"].filter(
    (name) => authBody.includes(`"${name}":`),
  );
  const missingGraphWrappers = EXPECTED_GRAPH_API_WRAPPERS.filter(
    (name) => !graphBody.includes(`"${name}":`),
  );
  const missingResearchWrappers = EXPECTED_RESEARCH_API_WRAPPERS.filter(
    (name) => !researchBody.includes(`"${name}":`),
  );
  const workspaceBody = schemas.get("workspace_api") ?? "";
  const missingWorkspaceWrappers = EXPECTED_WORKSPACE_API_WRAPPERS.filter(
    (name) => !workspaceBody.includes(`"${name}":`),
  );
  const forbiddenGraphFunctions = FORBIDDEN_GRAPH_API_FUNCTIONS.filter((name) =>
    graphBody.includes(`"${name}":`),
  );
  const leakedInternalFunctions = FORBIDDEN_EXPOSED_FUNCTIONS.filter(
    (name) =>
      authBody.includes(`"${name}":`) ||
      graphBody.includes(`"${name}":`) ||
      researchBody.includes(`"${name}":`),
  );

  const detail =
    artifacts.length > 0
      ? `test-extension artifacts: ${artifacts.join(", ")}`
      : !schemasExact
        ? `generated schemas ${JSON.stringify(schemaNames)} != ${JSON.stringify(EXPECTED_GENERATED_SCHEMAS)}`
        : leakedUnexposedSchemas.length > 0
          ? `unexposed schemas present: ${leakedUnexposedSchemas.join(", ")}`
          : !describesObservations
            ? "observations table missing from public"
            : authFunctions.length !== 2
              ? `auth_api wrappers incomplete: ${authFunctions.join(", ") || "none"}`
              : missingGraphWrappers.length > 0
                ? `graph_api wrappers missing: ${missingGraphWrappers.join(", ")}`
                : forbiddenGraphFunctions.length > 0
                  ? `unexpected graph_api functions: ${forbiddenGraphFunctions.join(", ")}`
                  : missingResearchWrappers.length > 0
                    ? `research_api wrappers missing: ${missingResearchWrappers.join(", ")}`
                    : missingWorkspaceWrappers.length > 0
                      ? `workspace_api wrappers missing: ${missingWorkspaceWrappers.join(", ")}`
                      : leakedInternalFunctions.length > 0
                        ? `internal functions exposed: ${leakedInternalFunctions.join(", ")}`
                        : `schemas ${schemaNames.join(", ")}; ${EXPECTED_GRAPH_API_WRAPPERS.length} graph_api + ${EXPECTED_RESEARCH_API_WRAPPERS.length} research_api + ${EXPECTED_WORKSPACE_API_WRAPPERS.length} workspace_api wrappers; api/private absent`;

  record(
    "generated database types describe the migration schema only",
    artifacts.length === 0 &&
      schemasExact &&
      leakedUnexposedSchemas.length === 0 &&
      describesObservations &&
      authFunctions.length === 2 &&
      missingGraphWrappers.length === 0 &&
      forbiddenGraphFunctions.length === 0 &&
      missingResearchWrappers.length === 0 &&
      missingWorkspaceWrappers.length === 0 &&
      leakedInternalFunctions.length === 0,
    detail,
  );
}

async function constraintsByNames(names) {
  const list = names.map((name) => `'${name}'`).join(", ");
  return queryJson(`
    select coalesce(jsonb_object_agg(conname, pg_get_constraintdef(oid)), '{}'::jsonb)
      from pg_constraint
     where conname = any (array[${list}]::text[]);`);
}

async function verifyManagementState() {
  const [observationColumns, connectionColumns] = await Promise.all([
    columnsOf("public", "observations"),
    columnsOf("public", "connections"),
  ]);

  const concurrencyColumns = ["active_revision_id", "status", "updated_at", "version"];
  const missingColumns = [
    ...concurrencyColumns
      .filter((column) => !observationColumns.has(column))
      .map((column) => `observations.${column}`),
    ...concurrencyColumns
      .filter((column) => !connectionColumns.has(column))
      .map((column) => `connections.${column}`),
  ];
  const statusDefs = await constraintsByNames([
    "observations_status_check",
    "connections_status_check",
  ]);
  const archivedConstraints = Object.values(statusDefs).filter((definition) =>
    definition.includes("'archived'"),
  ).length;

  record(
    "FE-03B management: optimistic-concurrency and archive columns/status are available",
    missingColumns.length === 0 && archivedConstraints === 2,
    missingColumns.length > 0
      ? `missing ${missingColumns.join(", ")}`
      : archivedConstraints === 2
        ? "version/status/updated_at/active_revision_id + archived status on both entities"
        : "archived status missing from a status constraint",
  );

  const constraintExpectations = {
    observations_title_check: "160",
    observations_safe_summary_check: "2000",
    observations_dimension_check: "64",
    observations_tags_check: "tags_within_limits",
    observations_raw_context_kind_check: "self_observation",
    connections_title_check: "160",
    connections_title_kind_check: "self_string",
    connections_safe_summary_check: "2000",
    connections_rationale_check: "10000",
    connections_rationale_kind_check: "self_string",
    connections_style_shape_check: "link_style_is_valid",
    connections_style_kind_check: "self_string",
  };
  const updateDefs = await constraintsByNames(Object.keys(constraintExpectations));
  const mismatchedConstraints = Object.entries(constraintExpectations)
    .filter(([name, expected]) => {
      const definition = updateDefs[name];
      return typeof definition !== "string" || !definition.includes(expected);
    })
    .map(([name]) => name);

  record(
    "FE-03B management: update field constraints match shared limits and personal-field rules",
    mismatchedConstraints.length === 0,
    mismatchedConstraints.length === 0
      ? `${Object.keys(constraintExpectations).length} constraints matched`
      : `missing/mismatched ${mismatchedConstraints.join(", ")}`,
  );

  const guardFunctions = await queryValue(`
    select count(*)
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private'
       and p.proname in ('connection_membership_violation', 'connection_members_guard');`);
  const memberTrigger = await queryValue(`
    select count(*)
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = 'connection_members'
       and t.tgname = 'connection_members_guard'
       and not t.tgisinternal;`);

  record(
    "FE-03B management: atomic membership replacement guards are present",
    guardFunctions === "2" && memberTrigger === "1",
    `functions=${guardFunctions} trigger=${memberTrigger}`,
  );
}

async function verifyManagementPreservation() {
  const [observationColumns, connectionColumns] = await Promise.all([
    columnsOf("public", "observations"),
    columnsOf("public", "connections"),
  ]);

  const preservation = {
    "public.connection_members": ["connection_id", "observation_id", "ordinal"],
    "public.research_entries": ["observation_id", "connection_id"],
    "public.graph_layout_positions": ["observation_id"],
    "private.observation_revisions": ["observation_id", "stage1", "stage2"],
    "private.connection_revisions": ["connection_id", "stage1", "stage2"],
    "private.observation_reveals": ["observation_id", "revision_id"],
    "private.connection_reveals": ["connection_id", "revision_id"],
    "private.observation_sources": ["observation_id", "revision_id", "source_id"],
    "private.connection_sources": ["connection_id", "revision_id", "source_id"],
    "private.sources": ["id"],
  };
  const missingPreservation = [];
  for (const [qualified, requiredColumns] of Object.entries(preservation)) {
    const [schema, table] = qualified.split(".");
    const columns = await columnsOf(schema, table);
    if (columns.size === 0) {
      missingPreservation.push(qualified);
      continue;
    }
    for (const column of requiredColumns) {
      if (!columns.has(column)) {
        missingPreservation.push(`${qualified}.${column}`);
      }
    }
  }

  record(
    "FE-03B management: archive preservation tables and columns exist",
    missingPreservation.length === 0,
    missingPreservation.length === 0
      ? `${Object.keys(preservation).length} tables`
      : `missing ${missingPreservation.join(", ")}`,
  );

  const searchableColumns = {
    observations: ["title", "safe_summary", "dimension", "tags", "kind", "status"],
    connections: ["title", "safe_summary", "kind", "status"],
  };
  const missingSearchColumns = [
    ...searchableColumns.observations
      .filter((column) => !observationColumns.has(column))
      .map((column) => `observations.${column}`),
    ...searchableColumns.connections
      .filter((column) => !connectionColumns.has(column))
      .map((column) => `connections.${column}`),
  ];
  const snapshotDefinition = await queryValue(`
    select pg_get_functiondef(p.oid)
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'api' and p.proname = 'get_graph_snapshot';`);
  const archivedExclusions = (snapshotDefinition.match(/<> 'archived'/g) ?? []).length;

  record(
    "FE-03B management: search-safe columns exist and graph projection excludes archived",
    missingSearchColumns.length === 0 && archivedExclusions >= 2,
    missingSearchColumns.length > 0
      ? `missing ${missingSearchColumns.join(", ")}`
      : `archived exclusions=${archivedExclusions}`,
  );
}

/**
 * BE-05-R1: attachment validation/cleanup trust boundary, creator-scoped reads,
 * research-entry parent cleanup and archived-checklist rejection. The exposed
 * workspace surface must never let an authenticated browser caller supply the
 * binary validation result itself.
 */
async function verifyWorkspaceSecurityBoundary() {
  const privileges = await queryJson(`
    select jsonb_build_object(
      'legacy_finalize', to_regprocedure('workspace_api.finalize_attachment(uuid,bigint,boolean,text)') is not null,
      'legacy_cleanup', to_regprocedure('workspace_api.complete_attachment_cleanup(uuid,boolean,text)') is not null,
      'auth_finalize', has_function_privilege('authenticated', 'workspace_api.finalize_attachment(uuid,uuid,bigint,boolean,text)', 'EXECUTE'),
      'anon_finalize', has_function_privilege('anon', 'workspace_api.finalize_attachment(uuid,uuid,bigint,boolean,text)', 'EXECUTE'),
      'svc_finalize', has_function_privilege('service_role', 'workspace_api.finalize_attachment(uuid,uuid,bigint,boolean,text)', 'EXECUTE'),
      'auth_cleanup', has_function_privilege('authenticated', 'workspace_api.complete_attachment_cleanup(uuid,uuid,boolean,text)', 'EXECUTE'),
      'anon_cleanup', has_function_privilege('anon', 'workspace_api.complete_attachment_cleanup(uuid,uuid,boolean,text)', 'EXECUTE'),
      'svc_cleanup', has_function_privilege('service_role', 'workspace_api.complete_attachment_cleanup(uuid,uuid,boolean,text)', 'EXECUTE'),
      'anon_schema', has_schema_privilege('anon', 'workspace_api', 'USAGE')
    );`);

  const definitions = await queryJson(`
    select jsonb_build_object(
      'list_owner_scoped', pg_get_functiondef('workspace_api.list_attachments(jsonb)'::regprocedure) like '%owner_id = auth.uid()%',
      'content_owner_scoped', pg_get_functiondef('workspace_api.get_attachment_content(uuid)'::regprocedure) like '%owner_id <> auth.uid()%',
      'finalize_actor_bound', pg_get_functiondef('workspace_api.finalize_attachment(uuid,uuid,bigint,boolean,text)'::regprocedure) like '%owner_id <> p_actor_id%',
      'cleanup_actor_bound', pg_get_functiondef('workspace_api.complete_attachment_cleanup(uuid,uuid,boolean,text)'::regprocedure) like '%m.user_id = p_actor_id%',
      'parent_cleanup_trigger', exists (
        select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
         join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relname = 'research_entries'
           and t.tgname = 'research_entries_attachment_cleanup' and not t.tgisinternal
      ),
      'parent_deleted_reason', coalesce((
        select pg_get_constraintdef(oid) from pg_constraint
         where conname = 'attachment_cleanup_reason_check'
      ), '') like '%parent_deleted%',
      'archived_checklist_guards', (
        select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'workspace_api'
           and p.proname in ('update_checklist_item', 'archive_checklist_item', 'reorder_checklist_items')
           and pg_get_functiondef(p.oid) like '%checklist_archived%'
      ) = 3
    );`);

  const checks = {
    legacyFinalizeRemoved: privileges.legacy_finalize === false,
    legacyCleanupRemoved: privileges.legacy_cleanup === false,
    finalizeServiceRoleOnly:
      privileges.auth_finalize === false &&
      privileges.anon_finalize === false &&
      privileges.svc_finalize === true,
    cleanupServiceRoleOnly:
      privileges.auth_cleanup === false &&
      privileges.anon_cleanup === false &&
      privileges.svc_cleanup === true,
    anonSchemaDenied: privileges.anon_schema === false,
    creatorScopedReads: definitions.list_owner_scoped === true && definitions.content_owner_scoped === true,
    actorBoundWrites: definitions.finalize_actor_bound === true && definitions.cleanup_actor_bound === true,
    parentCleanup: definitions.parent_cleanup_trigger === true && definitions.parent_deleted_reason === true,
    archivedChecklistGuards: definitions.archived_checklist_guards === true,
  };
  const failed = Object.entries(checks)
    .filter(([, ok]) => !ok)
    .map(([name]) => name);

  record(
    "BE-05-R1: attachment validation and cleanup trust boundary is enforced",
    failed.length === 0,
    failed.length === 0
      ? "service_role-only finalize/cleanup; creator-scoped reads; parent cleanup; archived checklist guards"
      : `failed: ${failed.join(", ")}`,
  );
}

async function main() {
  const mapping = await readFile(
    path.join(repoRoot, "src", "domain", "database-mapping.ts"),
    "utf8",
  );

  await verifyFieldMap(
    "observations",
    "public",
    "observations",
    extractObject(mapping, "observationFieldMap"),
  );
  await verifyFieldMap(
    "connections",
    "public",
    "connections",
    extractObject(mapping, "connectionFieldMap"),
  );
  await verifyFieldMap(
    "graph_layouts",
    "public",
    "graph_layouts",
    extractObject(mapping, "layoutFieldMap"),
  );
  await verifyVocabulary(mapping);
  await verifyTenantForeignKeys();
  await verifyDtoKeySets();
  await verifyNoStage2Leak();
  await verifyGeneratedTypes();
  await verifyManagementState();
  await verifyManagementPreservation();
  await verifyWorkspaceSecurityBoundary();

  const failed = results.filter((result) => !result.ok);
  for (const result of results) {
    console.log(
      `${result.ok ? "PASS" : "FAIL"}  ${result.name}${result.detail ? `\n      ${result.detail}` : ""}`,
    );
  }
  console.log(
    `\n${results.length - failed.length}/${results.length} mapping checks passed`,
  );

  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
