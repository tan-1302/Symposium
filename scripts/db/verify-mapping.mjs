#!/usr/bin/env node
/**
 * BE-01 database ↔ domain mapping verification.
 *
 * Proves that the shared C03 field maps in `src/domain/database-mapping.ts` still
 * describe the physical schema, that the closed vocabulary values are accepted by
 * the database, that every safe projection emits exactly the documented DTO key
 * set, and that the committed generated types describe only the migration-defined
 * schema (no test-extension artifacts).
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
  const describesObservations = /"observations":\s*\{/.test(source);

  record(
    "generated database types describe the migration schema only",
    artifacts.length === 0 && describesObservations,
    artifacts.length > 0
      ? `test-extension artifacts: ${artifacts.join(", ")}`
      : describesObservations
        ? "no test-extension artifacts"
        : "observations table missing",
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
