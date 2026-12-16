#!/usr/bin/env node
/**
 * Minimal PostgreSQL runner for the local Supabase stack.
 *
 * BE-01 deliberately adds no database client dependency: the disposable local
 * database is reached through the container's own `psql`, exactly as the BE-00
 * environment report verified. Nothing here touches a hosted project, and the
 * container name is overridable for a different local project id.
 *
 * Usage (library):
 *   import { runSql, queryJson, queryValue, DB_CONTAINER } from "./psql.mjs";
 */
import { spawn } from "node:child_process";

export const DB_CONTAINER =
  process.env.SYMPOSIUM_DB_CONTAINER ?? "supabase_db_symposium";

const PSQL_ARGS = [
  "exec",
  "-i",
  DB_CONTAINER,
  "psql",
  "-U",
  "postgres",
  "-d",
  "postgres",
  "-q",
  "-At",
  "-v",
  "ON_ERROR_STOP=1",
];

/**
 * Executes SQL as the local `postgres` role and resolves with the raw result.
 * `ON_ERROR_STOP` makes a failed statement a non-zero exit code, so a caller
 * can never mistake a partial script for success.
 */
export function runSql(sql) {
  return new Promise((resolve) => {
    const child = spawn("docker", PSQL_ARGS, {
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      resolve({ code: -1, stdout, stderr: `${stderr}${error.message}` });
    });
    child.on("close", (code) => {
      resolve({ code: code ?? -1, stdout, stderr });
    });

    child.stdin.end(sql);
  });
}

/** Single scalar value, trimmed; throws when the query fails or returns none. */
export async function queryValue(sql) {
  const result = await runSql(sql);
  if (result.code !== 0) {
    throw new Error(`SQL failed (${result.code}): ${result.stderr.trim()}`);
  }
  return result.stdout.trim();
}

/** Parses the first output line as JSON. */
export async function queryJson(sql) {
  const value = await queryValue(sql);
  return JSON.parse(value);
}

/** Runs several SQL statements concurrently (independent psql sessions). */
export function runConcurrently(statements, staggerMs = 150) {
  const sessions = statements.map(
    (sql, index) =>
      new Promise((resolve) => {
        setTimeout(() => {
          runSql(sql).then(resolve);
        }, index * staggerMs);
      }),
  );

  return Promise.all(sessions);
}

export function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** JWT claim preamble for a session that must act as a given user. */
export function asUser(userId) {
  return `set request.jwt.claims = '{"sub": "${userId}", "role": "authenticated"}';`;
}
