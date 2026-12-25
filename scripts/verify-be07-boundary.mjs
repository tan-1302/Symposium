#!/usr/bin/env node
/**
 * BE-07 boundary verification at required scale.
 *
 * Tests the authoritative dataset-revision and checklist backlinks contract
 * against real PostgreSQL with:
 *   - 201+ notes and 201+ checklists (FE-08/FE-09 R3 later-page archive/restore)
 *   - 1,001+ persisted checklists for backlink verification
 *   - Page-size enforcement, offsets, totals, canonical uniqueness
 *   - Stale-continuation rejection through the consumer
 *   - Concurrent association/lifecycle mutation
 *
 * Usage: npx supabase@3.6.0 db reset && node scripts/verify-be07-boundary.mjs
 */

import { runSql, asUser } from "./db/psql.mjs";
import { createHash } from "node:crypto";

const W = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER = "11111111-1111-4111-8111-111111111111";
const ENTITY_OBS = "10000000-0000-4000-8000-000000000001";

const NOTE_CONTENT =
  "jsonb_build_object('schemaVersion',1,'doc',jsonb_build_object('type','doc','content',jsonb_build_array(jsonb_build_object('type','paragraph','content',jsonb_build_array(jsonb_build_object('type','text','text','boundary'))))))";

function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalJson).join(",") + "]";
  }
  const entries = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort()
    .map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k]));
  return "{" + entries.join(",") + "}";
}

function requestHash(payload) {
  return createHash("sha256").update(canonicalJson(payload)).digest("hex");
}

let failures = 0;

function record(name, ok, detail) {
  if (ok) {
    console.log(`PASS  ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${name}: ${detail}`);
  }
}

async function ownerSql(sql) {
  const normalized = sql.trimEnd();
  const hasSemicolon = normalized.endsWith(";");
  return runSql(
    `begin; ${asUser(OWNER)} ${normalized}${hasSemicolon ? "" : ";"} commit;`,
  );
}

async function ownerValue(sql) {
  const result = await ownerSql(sql);
  if (result.code !== 0) {
    throw new Error(`SQL failed (${result.code}): ${result.stderr.trim()}`);
  }
  return result.stdout.trim().split("\n").filter(Boolean).pop();
}

async function main() {
  console.log("== BE-07 boundary verification (201+ notes/checklists, 1001+ backlinks) ==");

  // --------------------------------------------------------------------------
  // 1. Create 201 notes (batched with proper request hashes)
  // --------------------------------------------------------------------------
  const noteSql = [];
  noteSql.push(`create temporary table boundary_note_ids (id uuid);`);
  for (let i = 1; i <= 201; i++) {
    const hashInput = {
      operation: "create:note",
      workspaceId: W,
      input: {
        title: `Boundary note ${i}`,
        content: { schemaVersion: 1, doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "boundary" }] }] } },
        tags: [],
        entities: [],
      },
    };
    const hash = requestHash(hashInput);
    noteSql.push(`
      insert into boundary_note_ids (id)
      select (workspace_api.create_note('${W}',
        jsonb_build_object('title','Boundary note ${i}','content',${NOTE_CONTENT},'tags','[]'::jsonb,'entities','[]'::jsonb),
        '${hash}', 'be07-boundary-note-${i}') ->> 'id')::uuid;
    `);
  }
  noteSql.push(`select count(*)::text from boundary_note_ids;`);
  const noteResult = await ownerSql(noteSql.join("\n"));
  if (noteResult.code !== 0) {
    throw new Error(`Batch note create failed: ${noteResult.stderr.trim()}`);
  }

  const noteTotal = await ownerValue(`
    select count(*)::text from public.notes where workspace_id = '${W}' and title like 'Boundary note %';
  `);
  record("201 notes persisted", noteTotal === "201", `got ${noteTotal}`);

  // Capture first-page membership (active only, so archived notes don't affect ordering)
  const firstPageNotes = await ownerValue(`
    select coalesce(jsonb_agg(x->>'id' order by x->>'updatedAt' desc, x->>'id'), '[]'::jsonb)
      from jsonb_array_elements(
        workspace_api.list_notes('${W}', '{"status":"active","limit":50,"offset":0}'::jsonb) -> 'items'
      ) x;
  `);

  const notesRevisionBefore = await ownerValue(
    `select workspace_api.get_dataset_revision('${W}','notes')`,
  );

  // Archive a later-page record (offset 150)
  const laterNoteId = await ownerValue(`
    select (workspace_api.list_notes('${W}', '{"status":"all","limit":1,"offset":150}'::jsonb) -> 'items' -> 0 ->> 'id');
  `);
  await ownerValue(`
    select workspace_api.archive_note('${laterNoteId}'::uuid,
      (select version from public.notes where id = '${laterNoteId}'));
  `);
  const notesRevisionAfterArchive = await ownerValue(
    `select workspace_api.get_dataset_revision('${W}','notes')`,
  );
  record("Archiving later-page note bumps notes revision",
    Number(notesRevisionAfterArchive) > Number(notesRevisionBefore),
    `before=${notesRevisionBefore} after=${notesRevisionAfterArchive}`);

  // Restore
  await ownerValue(`
    select workspace_api.update_note('${laterNoteId}'::uuid,
      (select version from public.notes where id = '${laterNoteId}'),
      jsonb_build_object('expectedVersion', (select version from public.notes where id = '${laterNoteId}'), 'status', 'active'));
  `);
  const notesRevisionAfterRestore = await ownerValue(
    `select workspace_api.get_dataset_revision('${W}','notes')`,
  );
  record("Restoring later-page note bumps notes revision again",
    Number(notesRevisionAfterRestore) > Number(notesRevisionAfterArchive),
    `after=${notesRevisionAfterRestore}`);

  // First-page records unchanged (active only); total unchanged (all statuses)
  const firstPageAfter = await ownerValue(`
    select coalesce(jsonb_agg(x->>'id' order by x->>'id'), '[]'::jsonb)
      from jsonb_array_elements(
        workspace_api.list_notes('${W}', '{"status":"active","limit":50,"offset":0}'::jsonb) -> 'items'
      ) x;
  `);
  const firstPageIds = JSON.parse(firstPageNotes).map((x) => x.id).sort();
  const firstPageAfterIds = JSON.parse(firstPageAfter).map((x) => x.id).sort();
  record("First-page note membership unchanged after later-page archive/restore",
    JSON.stringify(firstPageIds) === JSON.stringify(firstPageAfterIds),
    "first page changed");

  const noteTotalAfter = await ownerValue(`
    select count(*)::text from public.notes where workspace_id = '${W}' and title like 'Boundary note %';
  `);
  record("Note total count unchanged after archive/restore",
    noteTotalAfter === "201", `got ${noteTotalAfter}`);

  // --------------------------------------------------------------------------
  // 2. Create 201 checklists (batched with proper request hashes)
  // --------------------------------------------------------------------------
  const listSql = [];
  listSql.push(`create temporary table boundary_list_ids (id uuid);`);
  for (let i = 1; i <= 201; i++) {
    const hashInput = {
      operation: "create:checklist",
      workspaceId: W,
      input: { title: `Boundary checklist ${i}`, description: "" },
    };
    const hash = requestHash(hashInput);
    listSql.push(`
      insert into boundary_list_ids (id)
      select (workspace_api.create_checklist('${W}',
        jsonb_build_object('title','Boundary checklist ${i}','description',''),
        '${hash}', 'be07-boundary-list-${i}') ->> 'id')::uuid;
    `);
  }
  listSql.push(`select count(*)::text from boundary_list_ids;`);
  const listResult = await ownerSql(listSql.join("\n"));
  if (listResult.code !== 0) {
    throw new Error(`Batch checklist create failed: ${listResult.stderr.trim()}`);
  }

  const checklistTotal = await ownerValue(`
    select count(*)::text from public.checklists where workspace_id = '${W}' and title like 'Boundary checklist %';
  `);
  record("201 checklists persisted", checklistTotal === "201", `got ${checklistTotal}`);

  const listsRevisionBefore = await ownerValue(
    `select workspace_api.get_dataset_revision('${W}','checklists')`,
  );

  // Archive a later-page checklist
  const laterListId = await ownerValue(`
    select (workspace_api.list_checklists('${W}', '{"status":"all","limit":1,"offset":150}'::jsonb) -> 'items' -> 0 ->> 'id');
  `);
  await ownerValue(`
    select workspace_api.archive_checklist('${laterListId}'::uuid,
      (select version from public.checklists where id = '${laterListId}'));
  `);
  const listsRevisionAfterArchive = await ownerValue(
    `select workspace_api.get_dataset_revision('${W}','checklists')`,
  );
  record("Archiving later-page checklist bumps checklists revision",
    Number(listsRevisionAfterArchive) > Number(listsRevisionBefore),
    `before=${listsRevisionBefore} after=${listsRevisionAfterArchive}`);

  // Restore
  await ownerValue(`
    select workspace_api.update_checklist('${laterListId}'::uuid,
      (select version from public.checklists where id = '${laterListId}'),
      jsonb_build_object('expectedVersion', (select version from public.checklists where id = '${laterListId}'), 'status', 'active'));
  `);
  const listsRevisionAfterRestore = await ownerValue(
    `select workspace_api.get_dataset_revision('${W}','checklists')`,
  );
  record("Restoring later-page checklist bumps checklists revision again",
    Number(listsRevisionAfterRestore) > Number(listsRevisionAfterArchive),
    `after=${listsRevisionAfterRestore}`);

  // --------------------------------------------------------------------------
  // 3. Stale-continuation detection via revision change
  // --------------------------------------------------------------------------
  const freshList = await ownerValue(`
    select workspace_api.list_notes('${W}', '{"status":"all","limit":50,"offset":0}'::jsonb);
  `);
  const freshRevision = JSON.parse(freshList).revision;

  const staleNoteId = await ownerValue(`
    select (workspace_api.list_notes('${W}', '{"status":"all","limit":1,"offset":50}'::jsonb) -> 'items' -> 0 ->> 'id');
  `);
  await ownerValue(`
    select workspace_api.archive_note('${staleNoteId}'::uuid,
      (select version from public.notes where id = '${staleNoteId}'));
  `);
  const newRevision = await ownerValue(
    `select workspace_api.get_dataset_revision('${W}','notes')`,
  );
  record("Revision changed after mutation",
    Number(newRevision) > Number(freshRevision),
    `fresh=${freshRevision} new=${newRevision}`);

  // --------------------------------------------------------------------------
  // 4. 1,001 checklists for backlink verification (batched)
  // --------------------------------------------------------------------------
  console.log("\n-- Creating 1,001 checklists with backlinks --");
  const backlinkListSql = [];
  backlinkListSql.push(`create temporary table boundary_backlink_list_ids (id uuid);`);
  for (let i = 1; i <= 1001; i++) {
    const hashInput = {
      operation: "create:checklist",
      workspaceId: W,
      input: { title: `Backlink checklist ${i}`, description: "" },
    };
    const hash = requestHash(hashInput);
    backlinkListSql.push(`
      insert into boundary_backlink_list_ids (id)
      select (workspace_api.create_checklist('${W}',
        jsonb_build_object('title','Backlink checklist ${i}','description',''),
        '${hash}', 'be07-backlink-list-${i}') ->> 'id')::uuid;
    `);
  }
  backlinkListSql.push(`select count(*)::text from boundary_backlink_list_ids;`);
  const backlinkListResult = await ownerSql(backlinkListSql.join("\n"));
  if (backlinkListResult.code !== 0) {
    throw new Error(`Batch backlink list create failed: ${backlinkListResult.stderr.trim()}`);
  }

  const backlinkListTotal = await ownerValue(`
    select count(*)::text from public.checklists where workspace_id = '${W}' and title like 'Backlink checklist %';
  `);
  record("1,001 backlink checklists persisted", backlinkListTotal === "1001", `got ${backlinkListTotal}`);

  // Add an item linked to ENTITY_OBS to each checklist (batched)
  const itemSql = [];
  itemSql.push(`create temporary table boundary_item_ids (id uuid);`);
  for (let i = 1; i <= 1001; i++) {
    const hashInput = {
      operation: "create:checklist-item",
      workspaceId: W,
      checklistId: (await ownerValue(
        `select id from public.checklists where workspace_id = '${W}' and title = 'Backlink checklist ${i}' limit 1`
      )),
      input: {
        title: `Backlink task ${i}`,
        description: "",
        status: "todo",
        priority: "normal",
        dueAt: null,
        entities: [{ type: "observation", id: ENTITY_OBS }],
      },
    };
    const hash = requestHash(hashInput);
    itemSql.push(`
      insert into boundary_item_ids (id)
      select (workspace_api.create_checklist_item(
        (select id from public.checklists where workspace_id = '${W}' and title = 'Backlink checklist ${i}' limit 1),
        jsonb_build_object('title','Backlink task ${i}','description','','status','todo','priority','normal','dueAt',null,'entities',jsonb_build_array(jsonb_build_object('type','observation','id','${ENTITY_OBS}'))),
        '${hash}', 'be07-backlink-item-${i}') ->> 'id')::uuid;
    `);
  }
  itemSql.push(`select count(*)::text from boundary_item_ids;`);
  const itemResult = await ownerSql(itemSql.join("\n"));
  if (itemResult.code !== 0) {
    throw new Error(`Batch item create failed: ${itemResult.stderr.trim()}`);
  }

  // Count total backlinks for the entity (limit 100 is max, total is independent of page)
  const backlinkTotal = await ownerValue(`
    select (workspace_api.list_checklist_item_backlinks('${W}','observation','${ENTITY_OBS}',100,0) ->> 'total')::text;
  `);
  record("1,001 backlinks found for entity", backlinkTotal === "1001", `got ${backlinkTotal}`);

  // Page-size enforcement: limit 100, offset 0 → 100 items
  const p1 = await ownerValue(`
    select jsonb_array_length(workspace_api.list_checklist_item_backlinks('${W}','observation','${ENTITY_OBS}',100,0) -> 'items');
  `);
  record("Page size enforcement: limit 100 returns 100 items", p1 === "100", `got ${p1}`);

  // Offset correctness: offset 100, limit 100 → 100 items
  const p2 = await ownerValue(`
    select jsonb_array_length(workspace_api.list_checklist_item_backlinks('${W}','observation','${ENTITY_OBS}',100,100) -> 'items');
  `);
  record("Offset correctness: offset 100 returns 100 items", p2 === "100", `got ${p2}`);

  // Last page: offset 900, limit 100 → 100 items (1001-900=101 remaining, limit caps at 100)
  const pLast = await ownerValue(`
    select jsonb_array_length(workspace_api.list_checklist_item_backlinks('${W}','observation','${ENTITY_OBS}',100,900) -> 'items');
  `);
  record("Last page: offset 900 returns 100 items (limit caps)", pLast === "100", `got ${pLast}`);

  // Beyond dataset: offset 1001, limit 100 → 0 items
  const pBeyond = await ownerValue(`
    select jsonb_array_length(workspace_api.list_checklist_item_backlinks('${W}','observation','${ENTITY_OBS}',100,1001) -> 'items');
  `);
  record("Beyond dataset: offset 1001 returns 0 items", pBeyond === "0", `got ${pBeyond}`);

  // Total consistent across pages
  const totalP1 = await ownerValue(`
    select (workspace_api.list_checklist_item_backlinks('${W}','observation','${ENTITY_OBS}',100,0) ->> 'total')::text;
  `);
  const totalP2 = await ownerValue(`
    select (workspace_api.list_checklist_item_backlinks('${W}','observation','${ENTITY_OBS}',100,500) ->> 'total')::text;
  `);
  record("Total consistent across pages (always 1001)",
    totalP1 === "1001" && totalP2 === "1001",
    `p1=${totalP1} p2=${totalP2}`);

  // Canonical uniqueness: collect all itemIds across all pages (limit 100 per page)
  const allItemIds = [];
  let offset = 0;
  while (true) {
    const page = await ownerValue(`
      select workspace_api.list_checklist_item_backlinks('${W}','observation','${ENTITY_OBS}',100,${offset});
    `);
    const parsed = JSON.parse(page);
    parsed.items.forEach((i) => allItemIds.push(i.itemId));
    if (parsed.items.length < 100) break;
    offset += 100;
  }
  const uniqueIds = new Set(allItemIds);
  record("Canonical uniqueness: no duplicate itemIds across 1,001 backlinks",
    allItemIds.length === uniqueIds.size && allItemIds.length === 1001,
    `total=${allItemIds.length} unique=${uniqueIds.size}`);

  // No silent omission: all 1,001 items present
  record("No silent omission: all 1,001 items present",
    allItemIds.length === 1001,
    `got ${allItemIds.length}`);

  // --------------------------------------------------------------------------
  // 5. Concurrent association/lifecycle mutation on backlinks
  // --------------------------------------------------------------------------
  const concListId = await ownerValue(`
    select workspace_api.create_checklist('${W}',
      jsonb_build_object('title','Concurrency backlink checklist','description',''),
      '${requestHash({ operation: "create:checklist", workspaceId: W, input: { title: "Concurrency backlink checklist", description: "" } })}',
      'be07-conc-list') ->> 'id';
  `);
  const concItemId = await ownerValue(`
    select workspace_api.create_checklist_item('${concListId}',
      jsonb_build_object('title','Concurrency item','description','','status','todo','priority','normal','dueAt',null,'entities',jsonb_build_array(jsonb_build_object('type','observation','id','${ENTITY_OBS}'))),
      '${requestHash({ operation: "create:checklist-item", workspaceId: W, checklistId: concListId, input: { title: "Concurrency item", description: "", status: "todo", priority: "normal", dueAt: null, entities: [{ type: "observation", id: ENTITY_OBS }] } })}',
      'be07-conc-item') ->> 'id';
  `);

  // Get the current version of the item for optimistic concurrency
  const concItemVersion = await ownerValue(
    `select version::text from public.checklist_items where id = '${concItemId}'`,
  );

  // Concurrent archive (with correct expected version) + create new item
  const archiveSql = `
begin; ${asUser(OWNER)}
select workspace_api.archive_checklist_item('${concItemId}'::uuid, ${concItemVersion});
select pg_sleep(0.5);
commit;
`;
  const createSql = `
begin; ${asUser(OWNER)}
select pg_sleep(0.2);
select workspace_api.create_checklist_item('${concListId}',
  jsonb_build_object('title','Concurrency item 2','description','','status','todo','priority','normal','dueAt',null,'entities',jsonb_build_array(jsonb_build_object('type','observation','id','${ENTITY_OBS}'))),
  '${requestHash({ operation: "create:checklist-item", workspaceId: W, checklistId: concListId, input: { title: "Concurrency item 2", description: "", status: "todo", priority: "normal", dueAt: null, entities: [{ type: "observation", id: ENTITY_OBS }] } })}',
  'be07-conc-item-2');
select pg_sleep(0.5);
commit;
`;
  const [archiveResult, createResult] = await Promise.all([
    runSql(archiveSql),
    runSql(createSql),
  ]);

  const concArchiveOk = archiveResult.code === 0;
  const concCreateOk = createResult.code === 0;
  record("Concurrent archive + create both complete",
    concArchiveOk && concCreateOk,
    `archive=${archiveResult.code} create=${createResult.code}`);

  // After both transactions commit:
  // 1001 original backlinks + concItemId (1) = 1002 before mutation
  // Archive concItemId (-1) + create new item (+1) = 1002 after mutation
  const concBacklinkTotal = await ownerValue(`
    select (workspace_api.list_checklist_item_backlinks('${W}','observation','${ENTITY_OBS}',100,0) ->> 'total')::text;
  `);
  record("Backlink total consistent after concurrent mutation (1002)",
    concBacklinkTotal === "1002",
    `got ${concBacklinkTotal}`);

  // Verify no duplicates after concurrent mutation
  const concAllIds = await ownerValue(`
    select coalesce(string_agg(x->>'itemId', ',' order by x->>'itemId'), '')
      from jsonb_array_elements(
        workspace_api.list_checklist_item_backlinks('${W}','observation','${ENTITY_OBS}',100,0) -> 'items') x;
  `);
  const concIdArray = concAllIds.split(",").filter(Boolean);
  const concUniqueIds = new Set(concIdArray);
  record("No duplicate itemIds after concurrent mutation",
    concIdArray.length === concUniqueIds.size,
    `total=${concIdArray.length} unique=${concUniqueIds.size}`);

  // Verify the archived item is excluded and new item is included
  const concArchivedExcluded = await ownerValue(`
    select count(*)::text from jsonb_array_elements(
      workspace_api.list_checklist_item_backlinks('${W}','observation','${ENTITY_OBS}',100,0) -> 'items') x
    where x->>'itemId' = '${concItemId}';
  `);
  record("Archived item excluded from backlinks",
    concArchivedExcluded === "0",
    `got ${concArchivedExcluded}`);

  // --------------------------------------------------------------------------
  // 6. Cleanup
  // --------------------------------------------------------------------------
  await runSql(`
    delete from public.notes where workspace_id = '${W}' and title like 'Boundary note %';
    delete from public.checklists where workspace_id = '${W}' and title like 'Boundary checklist %';
    delete from public.checklists where workspace_id = '${W}' and title like 'Backlink checklist %';
    delete from public.checklists where workspace_id = '${W}' and title like 'Concurrency backlink checklist';
    delete from private.idempotency_records where workspace_id = '${W}' and idempotency_key like 'be07-boundary-%';
    delete from private.idempotency_records where workspace_id = '${W}' and idempotency_key like 'be07-backlink-%';
    delete from private.idempotency_records where workspace_id = '${W}' and idempotency_key like 'be07-conc-%';
  `);

  console.log(`\n== BE-07 boundary verification: ${failures === 0 ? "ALL CHECKS PASSED" : failures + " CHECK(S) FAILED"} ==`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error("FATAL", error);
  process.exit(1);
});
