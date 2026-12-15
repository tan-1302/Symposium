#!/usr/bin/env node
/**
 * Regenerates `src/server/database/types.generated.ts` from the local stack.
 *
 * Written in Node rather than a shell redirect so the file is always UTF-8 with
 * LF endings on every platform (PowerShell's `>` would emit UTF-16).
 *
 * Usage: node scripts/db/generate-types.mjs
 * Requires: npx supabase@3.6.0 start
 */
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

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

child.on("close", async (code) => {
  if (code !== 0 || !output.includes("export type Database")) {
    console.error("Failed to generate database types.");
    console.error(errors.trim());
    process.exit(1);
  }

  const banner = `// AUTO-GENERATED — do not edit.\n// Source: npx supabase@3.6.0 gen types typescript --local\n// Schema: public (the private schema is deliberately not exposed to any client).\n\n`;

  await writeFile(target, banner + output.replace(/\r\n/g, "\n"), "utf8");
  console.log(`Wrote ${target}`);
});
