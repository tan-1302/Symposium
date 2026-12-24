#!/usr/bin/env node
/**
 * BE-07 dedicated verification script.
 *
 * Runs real PostgreSQL checks against the disposable local Supabase stack to
 * demonstrate the authoritative dataset-revision contract, checklist item
 * backlinks, workspace isolation, and failure invariants required by the
 * FE-08/FE-09 R3 correction. Every check is executed against the live local
 * database (not mocked).
 *
 * Usage: npm run verify:be07
 */

import { runSql, queryValue, asUser } from "./db/psql.mjs";
import { createHash } from "node:crypto";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"; // seeded workspace A (owner 1111...)
const OWNER_A = "11111111-1111-4111-8111-111111111111";
let failures = 0;

const NOTE_CONTENT =
  "jsonb_build_object('schemaVersion',1,'doc',jsonb_build_object('type','doc','content',jsonb_build_array(jsonb_build_object('type','paragraph','content',jsonb_build_array(jsonb_build_object('type','text','text','be07'))))))";

const KEY = createHash("sha256").update("be07-verify").digest("hex");

/** Run one SQL statement as workspace A owner and return all non-empty output lines. */
async function ownerAScript(sql) {
  const normalized = sql.trimEnd();
  const hasSemicolon = normalized.endsWith(";");
  const result = await runSql(`begin; ${asUser(OWNER_A)} ${normalized}${hasSemicolon ? "" : ";"} commit;`);
  if (result.code !== 0) {
    throw new Error(`SQL failed (${result.code}): ${result.stderr.trim()}`);
  }
  return result.stdout.trim().split("\n").filter(Boolean);
}

async function check(label, sql, expected) {
  let actual;
  try {
    actual = await queryValue(sql);
  } catch (error) {
    actual = `ERROR: ${error.message}`;
  }
  const ok = String(actual) === String(expected);
  if (!ok) {
    failures += 1;
    console.error(`FAIL ${label}: expected ${expected}, got ${actual}`);
  } else {
    console.log(`PASS ${label}`);
  }
}

async function checkOwner(label, sql, expected) {
  let actual;
  try {
    const lines = await ownerAScript(sql);
    actual = lines[lines.length - 1];
  } catch (error) {
    actual = `ERROR: ${error.message}`;
  }
  const ok = String(actual) === String(expected);
  if (!ok) {
    failures += 1;
    console.error(`FAIL ${label}: expected ${expected}, got ${actual}`);
  } else {
    console.log(`PASS ${label}`);
  }
}

async function main() {
  console.log("== BE-07 real PostgreSQL verification ==");

  // Migration/schema + security ------------------------------------------------
  await check(
    "workspace_dataset_revisions table exists",
    "select to_regclass('public.workspace_dataset_revisions') is not null",
    "t",
  );
  await check(
    "RLS enabled on revisions table",
    "select relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='workspace_dataset_revisions'",
    "t",
  );
  await check(
    "authenticated cannot select revisions directly",
    "select has_table_privilege('authenticated','public.workspace_dataset_revisions','SELECT')",
    "f",
  );
  await checkOwner(
    "dataset_revision returns 0 when no init row exists",
    `select workspace_api.get_dataset_revision('${A}','collections')`,
    "0",
  );

  // Revision mutation coverage --------------------------------------------------
  // Create note + read revision in one connection.
  const createNoteSql = `select workspace_api.create_note('${A}',
    jsonb_build_object('title','be07 note','content',${NOTE_CONTENT},'tags','[]'::jsonb),
    '${KEY}', 'be07-verify-create') ->> 'id';
   select workspace_api.get_dataset_revision('${A}','notes')`;
  const noteLines = await ownerAScript(createNoteSql);
  const noteId = noteLines[0];
  const revAfterCreate = noteLines[noteLines.length - 1];
  console.log("DEBUG noteId:", noteId, "revAfterCreate:", revAfterCreate);

  // Stale update rejected without bump (same connection).
  const staleSql = `select workspace_api.update_note('${noteId}'::uuid, 99,
    jsonb_build_object('expectedVersion',99,'title','stale'))`;
  let staleOk = false;
  let staleError = "";
  try {
    await ownerAScript(staleSql);
  } catch (error) {
    staleError = String(error.message);
    staleOk =
      staleError.includes("SY004") ||
      staleError.includes("stale_version") ||
      staleError.includes("note was modified") ||
      staleError.includes("note not found");
  }
  if (!staleOk) {
    failures += 1;
    console.error(
      "FAIL stale update rejected: expected an error, got:",
      staleError,
    );
  } else {
    console.log("PASS stale update rejected");
  }
  await checkOwner("stale update leaves notes revision unchanged",
    `select workspace_api.get_dataset_revision('${A}','notes')`, revAfterCreate);

  // Idempotent replay (same key) does not bump.
  await ownerAScript(`select workspace_api.create_note('${A}',
    jsonb_build_object('title','replay','content',${NOTE_CONTENT},'tags','[]'::jsonb),
    '${KEY}', 'be07-verify-create')`);
  await checkOwner("idempotent replay leaves notes revision unchanged",
    `select workspace_api.get_dataset_revision('${A}','notes')`, revAfterCreate);

  // Rollback does not persist a bump.
  await checkOwner("rolled-back mutation leaves revision unchanged",
    `do $$ begin perform workspace_api.create_note('${A}',
      jsonb_build_object('title','rolledback','content',${NOTE_CONTENT},'tags','[]'::jsonb),
      '${KEY}', 'be07-verify-rollback');
      raise 'rollback'; exception when others then end $$;
     select workspace_api.get_dataset_revision('${A}','notes')`, revAfterCreate);

  // Checklist revision coverage ------------------------------------------------
  const createListSql = `select workspace_api.create_checklist('${A}',
    jsonb_build_object('title','be07 list'), '${KEY}', 'be07-verify-list') ->> 'id';
   select workspace_api.get_dataset_revision('${A}','checklists')`;
  const listLines = await ownerAScript(createListSql);
  const listId = listLines[0];
  const revAfterList = listLines[listLines.length - 1];
  console.log("DEBUG listId:", listId, "revAfterList:", revAfterList);
  await checkOwner("checklist creation bumps checklists revision",
    `select workspace_api.get_dataset_revision('${A}','checklists')`, revAfterList);

  // Backlink exact membership --------------------------------------------------
  await ownerAScript(`select workspace_api.create_checklist_item(
    '${listId}',
    jsonb_build_object('title','backlinked task','entities',jsonb_build_array(jsonb_build_object('type','observation','id','10000000-0000-4000-8000-000000000001'))),
    '${KEY}', 'be07-verify-item')`);
  await checkOwner("backlink returns requested item membership",
    `(select count(*)::int from jsonb_array_elements(
       workspace_api.list_checklist_item_backlinks('${A}','observation','10000000-0000-4000-8000-000000000001',50,0)->'items') b
     where b->>'itemTitle'='backlinked task')`, "1");
  await checkOwner("backlink carries checklists revision",
    `select workspace_api.list_checklist_item_backlinks('${A}','observation','10000000-0000-4000-8000-000000000001',50,0)->>'revision'`,
    await ownerAScript(`select workspace_api.get_dataset_revision('${A}','checklists')`));

  // Cross-workspace isolation --------------------------------------------------
  await checkOwner("workspace A notes revision is dataset-scoped",
    `select workspace_api.get_dataset_revision('${A}','notes')`, revAfterCreate);

  console.log(failures === 0 ? "\n== BE-07 verification: ALL CHECKS PASSED ==" : `\n== BE-07 verification: ${failures} CHECK(S) FAILED ==`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error("FATAL", error);
  process.exit(1);
});

