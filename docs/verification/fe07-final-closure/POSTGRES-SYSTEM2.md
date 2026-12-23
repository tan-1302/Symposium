# System 2: disposable PostgreSQL shared-contract verification

Gate remains unexecuted. Run on System 2 using Node 22 and Docker Desktop. Do not run reset against the existing BE-06 stack. A separate checkout alone does not isolate Supabase: the checked-in project ID is `symposium` and ports are shared.

Use a dedicated disposable VM with its own Docker daemon (or an equivalently isolated host), separate from the BE-06 Docker daemon and filesystem. Keep the checked-in configuration unchanged. Do not stop, reset, rename or migrate BE-06 containers or edit its checkout. If that isolation is unavailable, leave this gate pending.

1. Transfer the reviewed FE-07 checkout/commit to the disposable VM; do not switch the active BE-06 checkout. Confirm `git rev-parse HEAD`, `node --version` (22), `docker context show`, and `docker ps -a` identify the intended disposable environment. No production credentials or remote database targets.
2. From the isolated repository root, run:

```powershell
npm ci
npm run db:start
npm run db:reset
npx --yes supabase@3.6.0 status -o env
```

`db:reset` applies all checked-in forward migrations and `supabase/seed.sql`, including deterministic Auth users/workspaces. Use only the local stack; do not pass `--linked` or a remote database URL. Inspect status locally; do not publish its credential output.

3. Set the local values reported by status in this shell (placeholders below are not literal values):

```powershell
$env:SYMPOSIUM_DB_CONTRACTS = '1'
$env:SYMPOSIUM_SUPABASE_URL = '<local API URL from status>'
$env:SYMPOSIUM_SUPABASE_PUBLISHABLE_KEY = '<local publishable/anon key from status>'
$env:SYMPOSIUM_DB_CONTAINER = 'supabase_db_symposium'
npm run db:contracts
```

The supported URL/key fallbacks are `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Explicit `SYMPOSIUM_*` values avoid inherited fallbacks. Confirm the URL is the disposable local API and the container is on its dedicated daemon. No service-role key is needed. The test uses ordinary Auth clients and prepares privileged synthetic fixtures through `docker exec ... psql`.

Expected: exit 0, `src/tests/integration/postgres-contracts.test.ts` executes and passes its gated parity test, with zero skipped tests. A skipped file is not parity evidence. Save commit, Node version, command exits and test output without credentials. On failure preserve the output and report it; do not alter migrations or adapters as part of frontend closure.

Optional additional database checks, separately identified from this gate: `npm run db:test`, `npm run db:types:check`, `npm run db:verify`, `npm run db:concurrency`. Do not run `db:types` because it writes generated code. The contract test mutates fixtures; reset only the disposable stack before another seeded test if needed.

After recording evidence, clear the four `SYMPOSIUM_*` shell variables and run `npm run db:stop` only on the disposable VM. Return evidence for independent review; BE-06 remains untouched.
