#!/usr/bin/env node
/**
 * Regenerates `src/server/database/types.generated.ts` from the local stack.
 *
 * Written in Node rather than a shell redirect so the file is always UTF-8 with
 * LF endings on every platform (PowerShell's `>` would emit UTF-16).
 *
 * BE-01-R1 / F5: generation refuses to run while a *test* extension is installed
 * in the `public` schema. The pgTAP and dblink extensions are installed by the
 * test files and by ad-hoc probes; if types are generated afterwards they contain
 * test-only functions/composite types and no longer describe the migration-defined
 * schema (which is what happened to the first BE-01 commit). Reset first.
 *
 * Usage: npm run db:reset          (clean migrations + seed)
 *        npm run db:types          (generate)
 *        npm run db:types:check    (fail when the committed file drifts)
 * Requires: npx supabase@3.6.0 start
 */
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { DB_CONTAINER, queryValue } from "./psql.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.resolve(
  here,
  "..",
  "..",
  "src",
  "server",
  "database",
  "types.generated.ts",
);

const TEST_EXTENSIONS = ["pgtap", "dblink"];

async function assertCleanPublicSchema() {
  const installed = await queryValue(`
    select count(*)
      from pg_extension
     where extname in (${TEST_EXTENSIONS.map((name) => `'${name}'`).join(", ")})
       and extnamespace = 'public'::regnamespace;`);

  if (installed !== "0") {
    throw new Error(
      [
        "Refusing to generate database types: a test extension is installed in the public schema.",
        "Generated types would then include test-only functions and would not describe the migration-defined schema.",
        `Reset the disposable database first:  npm run db:reset   (container: ${DB_CONTAINER})`,
      ].join("\n"),
    );
  }
}

function generate() {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "npx --yes supabase@3.6.0 gen types typescript --local",
      { shell: true, stdio: ["ignore", "pipe", "pipe"] },
    );

    let output = "";
    let errors = "";

    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      errors += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0 || !output.includes("export type Database")) {
        reject(
          new Error(
            `Failed to generate database types.\n${errors.trim()}`,
          ),
        );
        return;
      }
      resolve(output);
    });
  });
}

async function main() {
  await assertCleanPublicSchema();

  const output = await generate();
  const banner =
    "// AUTO-GENERATED — do not edit.\n" +
    "// Source: npx supabase@3.6.0 gen types typescript --local\n" +
    "// Schemas: public + auth_api + graph_api + research_api + workspace_api + account_api + admin_api (api and private are deliberately not exposed to any client).\n\n";
  const rendered =
    banner +
    output
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+$/gm, "");

  if (process.argv.includes("--check")) {
    const existing = (await readFile(target, "utf8")).replace(/\r\n/g, "\n");
    if (existing !== rendered) {
      console.error(
        "Generated database types drift from the migration-defined schema.",
      );
      console.error(`Run: npm run db:reset && npm run db:types   (target: ${target})`);
      process.exit(1);
    }
    console.log(`Up to date: ${target}`);
    return;
  }

  await writeFile(target, rendered, "utf8");
  console.log(`Wrote ${target}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
