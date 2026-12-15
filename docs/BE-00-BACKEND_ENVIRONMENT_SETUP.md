# BE-00 — Backend environment and coordination setup

**Date:** 2026-12-13
**Owner:** System 2 (backend, database, security)
**Status:** Environment **provisioned and verified end-to-end** (fourth pass). A
genuine Windows restart applied the pended `VirtualMachinePlatform` servicing
transaction: `vmcompute` is registered and running, WSL 2 starts, Docker Desktop
serves a Linux engine, and the local Supabase stack (PostgreSQL 17.12, REST,
Auth, Studio) passed every check in §14. See §15 for the evidence. **BE-01 is
not started.**

> **Provenance and integration (2026-12-14, System 2).** This report was written
> and verified in the pre-integration SHA-1 checkout
> (`https://github.com/Rizpal/Sympo1`, nested path
> `genhacks\Symposium-main\Symposium-main`). This repository
> (`tan-1302/Symposium`) uses the Git **SHA-256** object format with a flat
> layout, so the two histories cannot share objects (`fatal: mismatched
> algorithms: client sha1; server sha256`). The BE-00 commits `227b4a2`,
> `4b02da7` and `9dba812` are preserved unchanged there on branch
> `backup/be00-9dba812` and tag `be00-9dba812`; the surviving artefacts were
> re-applied here as documentation only. Paths written as `docs/...` map
> directly to this repository, and the application source that was under
> `Symposium-main/Symposium-main/src` now lives at `src/`. No recorded result
> was altered by the integration.

This document records the actual BE-00 inspection. Nothing here claims a
database, authentication or provider integration exists.

> **Reading order:** §0–§10 are the original inspection baseline. §11 is the
> execution update from the provisioning pass and supersedes the status values
> in §2, §3, §8 and §10. §12 is the checkpoint written before the restart.
> §13 records what the first restart actually achieved and the root cause of the
> blocker; §14 is the resumption procedure; **§15 is the final, passing
> verification after the genuine restart and supersedes §13.**

---

## 11. Execution update — toolchain provisioning (2026-12-13, second pass)

This section records what was actually executed, with results. It does not
repeat the architectural review in §1–§7.

### 11.1 Host and privilege

| Item | Actual |
| --- | --- |
| OS | Windows 11 Home Single Language, version 10.0.26300.10075 (build 26300) |
| CPU / RAM | AMD Ryzen 5 5600H, 6 cores; 15.4 GB RAM; 289.1 GB free on `C:` |
| Architecture | AMD64 / 64-bit |
| Virtualization | `VirtualizationFirmwareEnabled=True`, `HypervisorPresent=True` |
| Session | Standard token (medium integrity). The account is in `BUILTIN\Administrators`, so UAC consent elevation was possible; one elevated run was performed with the owner approving the UAC prompt. |

### 11.2 Git baseline

The checkout is now a valid clone/working repository (created at the owner's
request so System 1 and System 2 share one remote):

| Item | Actual |
| --- | --- |
| Root | `C:/Users/anshu/OneDrive/Desktop/genhacks` |
| Remote | `origin https://github.com/Rizpal/Sympo1.git` (fetch and push) |
| Branch / commit | `main`, `5abe24a` — “Initial commit: Symposium workspace (app source, docs, frontend/database kit)” |
| `git fetch --all --prune` | exit 0; no remote changes |
| Other branches | none locally or remotely (`frontend-dev`, `backend-dev` do not exist) |
| Working tree | clean before documentation edits |

The repository still contains the double nesting
(`genhacks/Symposium-main/Symposium-main`), the stray root `package-lock.json`
and the duplicated development-kit folder. **No restructuring was performed**;
it is a coordinated change while System 1 owns FE-03A.

### 11.3 Node.js, npm and project dependencies

- Node `v26.15.0`, npm/npx `11.21.3`. `package.json` has **no `engines` field**;
  `README.md` requires Node ≥ 20.9, so the installed runtime satisfies it.
- The first `npm ci` failed with **EPERM (`errno -4048`)** unlinking
  `node_modules/lightningcss-win32-x64-msvc/lightningcss.win32-x64-msvc.node`.
  Cause: a pre-existing `next dev -p 3000` server (PIDs 28648 → 26000) had that
  native module loaded. That project-owned stale dev server was stopped, ports
  3000/3210 became free, and the install succeeded.
- `npm ci --no-audit --no-fund` → **exit 0, “added 453 packages in 2m”**.
  Warnings only: the known ESLint 10 vs `eslint-plugin-import` / `jsx-a11y` /
  `react` peer ranges, and npm 11 `allowScripts` not covering
  `esbuild@0.28.2`'s postinstall. Tests still pass; the CI policy question
  remains open (§4).
- No dependency version, manifest or lockfile was changed.

### 11.4 Frontend gates and browser verification

| Check | Command | Actual |
| --- | --- | --- |
| Lint | `npm run lint` | **exit 0**, no findings |
| Types | `npm run typecheck` | **exit 0**, no diagnostics |
| Unit | `npm test` | **exit 0**, 4 files / **24 tests passed**, ~1.15 s |
| Build | `npm run build` | **exit 0**, same static routes as §8 |
| Dev server | `next dev -p 3210` (temporary) | ready; port 3210 listening |
| Routes | `Invoke-WebRequest` | `/` → **307**, `/settings` → **200**, `/nope` → **404**; the other routes were also 200 (terminal output interleaved) |
| Browser | headless Chrome 1440×900, isolated profile | DOM shows “**14 nodes · 13 edges**”, 14 node elements and 13 relationship labels, no application errors; screenshot `%TEMP%\sym-playground.png` inspected visually (shell, graph, inspector, monochrome glass all correct) |

The temporary dev server was stopped afterwards; ports 3000 and 3210 are free.

### 11.5 WSL 2 and Docker Desktop

| Item | Actual |
| --- | --- |
| WSL before | WSL package **3.0.5.0** (kernel 6.18.58.1) present; default version 2; **no distribution**; WSL 2 could not start |
| Optional features before | `VirtualMachinePlatform` **enabled**; `Microsoft-Windows-Subsystem-Linux` **disabled** |
| Elevated run | enabled both features (`RestartNeeded=True`), `wsl --set-default-version 2`, `wsl --install --no-distribution` |
| Optional features after | both `InstallState = 1` (enabled) |
| Reboot pending | **yes** — CBS `RebootPending`, WU `RebootRequired` and `PendingFileRenameOperations` all true; WSL 2 still refuses to start until the reboot |
| Docker before | not installed; `docker` not on PATH |
| Docker after | **Docker Desktop 4.102.0** via `winget install --id Docker.DockerDesktop -e --silent` → **exit 0, “Successfully installed”**; `C:\Program Files\Docker\Docker` exists; `com.docker.service` present (Stopped / Manual) |

No WSL distribution was installed (`--no-distribution`), which the Docker
Desktop WSL 2 backend does not require.

### 11.6 Supabase CLI and disposable environment

- `npx --yes supabase --version` → **3.6.0** (exit 0). No global install and no
  change to `package.json`.
- Created `C:\Users\anshu\symposium-db-environment-test` (outside the repo) and
  ran `npx supabase init` → **“Finished supabase init.”** It generated
  `supabase/config.jsonc` (CLI v2 configuration format) and `supabase/README.md`.
- Local ports: API **54321**, DB **54322**, Studio **54323**, Inbucket **54324**,
  edge runtime/analytics **54327**, pooler **54329**. Nothing was listening on
  54321–54329 before starting.
- Nothing has been started yet: `supabase start` requires Docker, which requires
  the reboot.

### 11.7 Not executed in this pass

`docker --version` / `version` / `info` / `hello-world`, `supabase start` /
`status`, PostgreSQL queries, JSONB/UUID/RLS checks, the Studio HTTP check and
`supabase stop`. They are blocked only by the pending reboot (§12). No hosted
Supabase project, credential, migration, seed or provider call was created.

## 12. Post-reboot verification plan (checkpoint)

State is also saved outside the repository at
`C:\Users\anshu\.symposium\be00-checkpoint.md` so an interrupted session can
resume. Remaining sequence:

1. `wsl --status` / `wsl --version`; confirm WSL 2 starts and default version 2.
2. Start Docker Desktop, accept its licence if prompted, wait for the engine;
   `docker --version`, `docker version`, `docker info`,
   `docker run --rm hello-world` must succeed.
3. `cd C:\Users\anshu\symposium-db-environment-test`; `npx supabase start`;
   `npx supabase status` (record the actual Studio URL).
4. PostgreSQL checks inside the DB container: `SELECT version()`,
   `current_database()`, `current_timestamp`; availability of UUID
   (`gen_random_uuid`), JSONB, foreign keys, transactions, RLS; JSONB round-trip
   of a LaTeX string with backslashes.
5. HTTP check of Supabase Studio at the reported port (localhost only).
6. `npx supabase stop` (keep volumes; no `--no-backup`/destructive flags).
7. Finalise this report and `docs/DEVELOPMENT_LOG.md`, commit locally, and stop
   at the BE-00 boundary (no push, no `backend-dev`, no BE-01).

## 13. Post-restart attempt — what the restart actually achieved (2026-12-13, third pass)

The restart recorded in §12 was performed (last boot `2026-12-13 23:04:25`
local). This pass re-ran every check in the §12 order autonomously. The result
is **negative for steps 1–6**: WSL 2 still refuses to start, so the Docker
engine has no backend and the Supabase stack cannot be started. The cause is a
Windows servicing transaction that was pended before the restart and was *not*
applied during it.

Nothing was installed, upgraded or removed in this pass. No container, image,
volume, table, migration, seed, role or credential was created. The only changes
are documentation.

### 13.1 WSL 2 — still not operational

| Check | Command | Actual result |
| --- | --- | --- |
| Default version | `wsl --status` | `Default Version: 2` |
| Start WSL 2 | `wsl --status` | **fails (exit 1)**: “WSL2 is unable to start since virtualization is not enabled on this machine. Please ensure the "Virtual Machine Platform" optional component is enabled and virtualization is turned on in your computer's firmware settings.” |
| Package version | `wsl --version` | WSL **3.0.5.0**, kernel **6.18.58.1-1**, WSLg 1.0.79, MSRDC 1.2.7391, Direct3D 1.611.1 |
| Distributions | `wsl -l -v` | “Windows Subsystem for Linux has no installed distributions.” (expected — `--no-distribution`) |
| Service | `Get-Service WSLService` | Running / Automatic |
| Firmware virtualization | `Win32_Processor` | `VirtualizationFirmwareEnabled = True` |
| Hypervisor | `Win32_ComputerSystem`, `Win32_DeviceGuard` | `HypervisorPresent = True`; `VirtualizationBasedSecurityStatus = 2` with HVCI running, i.e. a hypervisor **is** active |
| Optional features | `Win32_OptionalFeature` | `Microsoft-Windows-Subsystem-Linux` = **1** (enabled), `VirtualMachinePlatform` = **1** (enabled), `HypervisorPlatform` = 2 (disabled — not required for WSL 2) |
| HCS binary | `Test-Path C:\Windows\System32\vmcompute.exe` | **MISSING** (`vmcompute.dll` missing too); the payload exists only in `WinSxS\amd64_hyperv-compute-host-service_10.0.26100.10068/10248` |
| HCS service | `HKLM\SYSTEM\CurrentControlSet\Services\vmcompute` | **not registered**; `HvHost` is present and Running |
| Pending servicing | CBS registry | `Component Based Servicing\RebootPending` present, `WindowsUpdate\Auto Update\RebootRequired` present, `PackagesPending\FODOrOCPended = 1`, `PendingFileRenameOperations` non-empty |

This is therefore **not** a firmware, edition or hypervisor problem: the feature
payload is staged on disk, but its service registration has not been committed.

### 13.2 Docker Desktop and the Docker CLI

| Check | Command | Actual result |
| --- | --- | --- |
| Desktop installed/running | `Get-Process` | Docker Desktop 4.102.0 since 23:05:05 (`Docker Desktop` ×4, `com.docker.backend` ×2, `com.docker.build`); `com.docker.service` present, Stopped / Manual (normal for the WSL 2 backend) |
| Desktop backend setting | `%APPDATA%\Docker\settings-store.json` | `"EngineTypeWindows": "wsl2"`, `"AutoStart": false` |
| Desktop session | `%LOCALAPPDATA%\Docker\log\host\Docker Desktop.exe.log` | backend launched 23:05:05; Docker Hub login completed 23:07:23 — the UI and backend host run, but the `docker-desktop` WSL 2 distribution cannot be created |
| CLI on PATH | `docker --version` | **`Docker version 29.10.1, build c48360f`** (exit 0) |
| Client/server | `docker version` | prints the Client block, then blocks; **no Server section** |
| Contexts | `docker context ls` | `default` → `npipe:////./pipe/docker_engine`; **`desktop-linux` (active)** → `npipe:////./pipe/dockerDesktopLinuxEngine` |
| Engine | `docker info` | **no output, no exit within 20 s**, repeated with a 25 s limit — killed |
| Containers | `docker ps` | same block, no output within 25 s |
| Linux container run | `docker run --rm hello-world` | same block, no output within 25 s — **not executed** |
| Named pipes | `[IO.Directory]::GetFiles('\\.\pipe\')` | `dockerDesktopLinuxEngine`, `docker_engine`, `dockerDesktopEngine`, … exist (created by the Desktop frontend) but nothing serves them, which is why the CLI hangs instead of returning an error |

The CLI is installed, on `PATH` and correctly pointed at the `desktop-linux`
context. The **engine is absent**.

### 13.3 Supabase CLI and the disposable project

- `npx --yes supabase --version` → **3.6.0** (exit 0). No global install, no `package.json` change.
- `C:\Users\anshu\symposium-db-environment-test` is intact (only `supabase\config.jsonc` plus the `supabase\README.md` from `supabase init`). Values unchanged: `project_id` `symposium-db-environment-test`, API **54321**, DB **54322** (major 17), Studio **54323**, Inbucket **54324**, analytics **54327**, pooler **54329** (disabled).
- `npx supabase status` in that directory → **`Not linked.`** (exit 0): no local stack is running.
- `npx supabase start` → **no output**, still running after ~5 minutes; the process tree was terminated. It blocks on the same unreachable Docker endpoint.
- `Get-NetTCPConnection -State Listen` for 54320–54330 → **nothing listening**.
- `http://127.0.0.1:54323` → **“Unable to connect to the remote server”** (Studio not started).
- No `psql`, `pg_ctl` or `postgres` on `PATH`, so PostgreSQL is reachable only through those containers.

### 13.4 Root cause — a servicing transaction that is still pended

Evidence from `C:\Windows\Logs\CBS\CBS.log` and `C:\Windows\Logs\DISM\dism.log`:

| Time (local) | Log entry / fact |
| --- | --- |
| 22:48:09, 22:48:52 | DISM: `EnableFeatureName: Microsoft-Windows-Subsystem-Linux`, then `EnableFeatureName: VirtualMachinePlatform` (the elevated run of §11.5) |
| 22:48:25 | `Exec: Another Package has already required a reboot so transaction commit was skipped, this Package's changes need to be pended.` |
| 22:48:45 | `Component changelist required a reboot - 146 components are marked BootCritical` |
| 22:48:48, 22:49:05 | `Exec: Pended transaction, changes will be applied during shutdown/startup processing.` and `TI: CBS has signaled that a reboot is required.` |
| 22:48:52, 22:49:08 | DISM maps both features to `DISM_INSTALL_STATE_INSTALLED`; every session ends `Reboot required: yes` |
| 22:38:00 | CSI: `Missing owner for service vmcompute in component HyperV-Compute-Host-Service, version 10.0.26100.10248` — the service record was not created |
| 23:04:04 | Shutdown: `Starting shutdown processing in TrustedInstaller service.` followed by `Shtd: Deferring shutdown processing at users request` (Fast Startup defers servicing by design) |
| 23:04:25 | Boot: Kernel-Boot event 27, `The boot type was 0x0`; `HiberbootEnabled = 1` |
| 23:10:50 | `TI: started and RebootPending volatile key indicates that a reboot is pending, skip startup processing.` |

Net effect: the transaction is still pended, `vmcompute` is still absent, and
WSL 2 keeps refusing to start. The `wsl --status` message points at the
“Virtual Machine Platform optional component”, which is exactly the transaction
that never ran.

### 13.5 Why the last restart did not apply it

The machine was **shut down and powered on**, not restarted. With Fast Startup
enabled (`HiberbootEnabled = 1`), `shut down` hibernates the kernel session,
CBS defers shutdown processing (see the 23:04:04 line), and the next power-on
resumes that session, so TrustedInstaller skips startup processing and the
pended changes stay pended. A **Restart** (`shutdown /r`) performs the real
shutdown/startup processing that applies them.

### 13.6 What this does not change

- The §11.4 frontend results still stand; the repository content is unchanged apart from these documents.
- No reinstall of WSL, Docker Desktop or the Supabase CLI is warranted: all three are present, current, and (CLI/client side) working.
- BE-01 stays blocked. No production table or migration may be created until this environment check passes, and FE-03A contracts remain untouched.

## 14. Resumption procedure after a full restart

1. Restart, do not shut down: `shutdown /r /t 0` (or Start → Restart). Expect servicing to run at shutdown/startup.
2. After sign-in, verify in this order — every line must be positive:
   - `wsl --status` → default version 2 and **no** “virtualization is not enabled” text;
   - `Test-Path C:\Windows\System32\vmcompute.exe` → `True`, and `Get-Service vmcompute` → `Running`;
   - `docker version` → a **Server** section (29.x, `linux/amd64`); `docker info` and `docker ps` → exit 0;
   - `docker run --rm hello-world` → “Hello from Docker!”.
3. `cd C:\Users\anshu\symposium-db-environment-test`; `npx supabase start` (first run pulls images, allow several minutes); `npx supabase status`.
4. PostgreSQL checks through the container: `docker exec` + `psql -U postgres` from the container only — `SELECT version(), current_database(), current_timestamp;`, `SELECT gen_random_uuid();`, a JSONB round trip of a LaTeX string such as `{"tex": "\\frac{a}{b} \\\\ \\sqrt{2}"}`, and confirm `pgcrypto`/UUID, foreign keys, transactions and RLS are available.
5. Studio HTTP check at `http://127.0.0.1:54323` (expect 200/HTML).
6. `npx supabase stop` — keep volumes, no destructive flags.
7. Add §15 with the results, update `docs/DEVELOPMENT_LOG.md`, commit locally, and stop at the BE-00 boundary (no push, no `backend-dev`, no BE-01).

If step 2 still fails after a genuine restart, escalate — in this order — to
`wsl --update`, then an elevated
`DISM /Online /Enable-Feature /FeatureName:VirtualMachinePlatform /All /NoRestart`
followed by `DISM /Online /Cleanup-Image /RestoreHealth` and one more restart,
capturing `%LOCALAPPDATA%\Docker\log\vm\*.log` each time. This is not expected:
the payload is already staged and only finalisation is missing.

---

## 15. Final verification — post-restart pass (2026-12-13, fourth pass): PASSED

A genuine Windows restart (`Restart`, not `shut down` → power on) was performed.
This pass re-ran the §14 procedure in order and **every check passed**. The
pended servicing transaction described in §13.4 was applied during
shutdown/startup; nothing was reinstalled, no Windows feature was toggled, no
Docker volume was deleted, and no schema, migration, seed, credential or hosted
project was created.

### 15.1 What the restart changed

| Check | Command | Actual result |
| --- | --- | --- |
| WSL 2 starts | `wsl --status` | `Default Distribution: docker-desktop`, `Default Version: 2` — **no** "virtualization is not enabled" text, exit 0 (previously exit 1) |
| HCS binary restored | `Test-Path C:\Windows\System32\vmcompute.exe` | **True** (was missing in §13.1) |
| HCS service registered | `Get-Service vmcompute` | **Running / Manual** (previously not registered) |
| Hyper-V host service | `Get-Service HvHost` | Running |

### 15.2 The seven prerequisite checks (§14 step 2)

| # | Command | Actual result |
| --- | --- | --- |
| 1 | `wsl --status` | exit 0; default distribution `docker-desktop`; default version 2 |
| 2 | `Get-Service vmcompute` | **Running**, StartType `Manual` |
| 3 | `Test-Path C:\Windows\System32\vmcompute.exe` | **True**; `HvHost` also Running |
| 4 | `docker version` | Client **29.10.1** (`c48360f`), API 1.57, `windows/amd64`, context `desktop-linux`; **Server: Docker Desktop 4.102.0 (247973)**, Engine **29.10.1** (`54cd494`, built 2026-11-24 19:44:43), `linux/amd64`, containerd `v2.4.2`, runc `1.5.3`, docker-init `0.19.0` |
| 5 | `docker info` | exit 0; Server 29.10.1, Storage Driver `overlayfs` (`io.containerd.snapshotter.v1`), cgroup v2, kernel **6.18.58.1-microsoft-standard-WSL2**, `OSType: linux`, `x86_64`, 12 CPUs, 7.462 GiB, root `/var/lib/docker`, swarm inactive, `runc` default runtime, seccomp builtin |
| 6 | `docker ps -a` | exit 0, empty table (no containers before the stack was started) |
| 7 | `docker run --rm hello-world` | exit 0, **"Hello from Docker!"**; pulled `library/hello-world:latest`, digest `sha256:8c1bdbe92e92a6c632bd8ece95b3547a40c7607df1e44fd91f649a030a4abdd1` |

The Docker named pipes now have a real backend, so the CLI no longer blocks.

### 15.3 Supabase stack (§14 step 3)

- `npx --yes supabase@3.6.0 start` in `C:\Users\anshu\symposium-db-environment-test`
  → ready in **4 min 47 s** (first run: 12 images pulled), ending in
  `Started supabase local development setup.`
- Images pulled (all `public.ecr.aws/supabase/*`): `postgres:17.12.0.006`,
  `gotrue:v2.199.0`, `postgrest:v16.7`, `realtime:v2.190.3`,
  `storage-api:v1.106.5`, `postgres-meta:v1.1.1`,
  `studio:2026.12.07-sha-9140cc7`, `edge-runtime:v1.81.0`, `kong:2.8.1`,
  `mailpit:v1.31.3`, `logflare:1.50.15`, `vector:0.58.0-alpine`.
- `docker ps` listed **12** `supabase_*` containers: `db`, `rest`, `auth`,
  `realtime`, `storage`, `pg_meta`, `edge_runtime`, `studio`, `kong`,
  `inbucket`, `analytics`, `vector`. The pooler port 54329 is disabled in
  `config.jsonc`, so no pooler container exists.
- Published ports actually listening: **54321** (API/Kong), **54322** (DB),
  **54323** (Studio), **54324** (Mailpit/Inbucket), **54327** (analytics).
  54329 is **not** listening, as configured.
- Reported URLs: project `http://127.0.0.1:54321`, REST `…/rest/v1`, GraphQL
  `…/graphql/v1`, Edge Functions `…/functions/v1`, database
  `postgresql://postgres:postgres@127.0.0.1:54322/postgres`.
- `npx supabase status` → prints the full stack table (`Studio
  http://127.0.0.1:54323`, `Mailpit http://127.0.0.1:54324`,
  `MCP http://127.0.0.1:54321/mcp`) and the expected `Not linked.` line,
  because this disposable project has never been linked to a hosted project.

### 15.4 PostgreSQL, JSONB/LaTeX, keys, transactions and RLS (§14 step 4)

Executed with `docker exec -i supabase_db_symposium-db-environment-test psql -U
postgres -d postgres` — the container's own client. No host `psql` install was
needed and nothing was installed.

| Check | Actual result |
| --- | --- |
| Identity | `PostgreSQL 17.12 on x86_64-pc-linux-gnu (gcc 15.2.0, 64-bit)`; `current_database = postgres`; `current_timestamp` `2026-12-13 18:22:28.145685+00` (= 23:52 local) |
| Encoding / literals | `server_encoding = UTF8`; `standard_conforming_strings = on` |
| UUID | `gen_random_uuid()` → `1ae1c2fe-c20d-46b6-9126-f4b50baa1011`; `uuid_and_jsonb_types = ok` |
| JSONB LaTeX round trip | stored `{"formula": "\\frac{a}{b} + \\sqrt{x^2 + y^2}", "cmd": "\\alpha \\beta \\gamma", "line": "first\\nsecond", "pct": "x \\% y"}` and read back **`\frac{a}{b} + \sqrt{x^2 + y^2}`, `\alpha \beta \gamma`, `first\nsecond`, `x \% y`** → `latex_backslash_roundtrip = ok`, `jsonb_typeof = object` |
| JSONB operators | containment `@> '{"cmd": "\\alpha \\beta \\gamma"}'::jsonb` = true; `jsonb_set(doc, '{formula}', '"\\int_0^1 f(x)\\,dx"')` = `\int_0^1 f(x)\,dx` → both `= ok` |
| GIN index | `CREATE INDEX … USING gin (doc jsonb_path_ops)` succeeded (`gin_index = ok`) |
| Foreign keys | valid child insert accepted; a random parent UUID raised `foreign_key_violation`, caught in a `DO` block → `fk_violation_caught = ok` |
| Transactions | 3 rows after `COMMIT`; after inserting 2 more and `ROLLBACK` still **3** rows (`rows_after_rollback = 3`) |
| RLS enabled | `relrowsecurity = true` (and `relforcerowsecurity = true` when forced); `policy_count = 1` |
| RLS enforcement | probe role `be00_probe` (`NOBYPASSRLS`, `LOGIN`) over TCP: `rows_as_alice = 1` payload `{"n": 1}`; `rows_as_bob = 1` payload `{"n": 2}`; `rows_as_mallory = 0` |
| Extensions | `pg_stat_statements 1.11`, `pgcrypto 1.3`, `plpgsql 1.0`, `supabase_vault 0.3.2`, `uuid-ossp 1.1` |
| Roles | `anon`/`authenticated` `bypassrls = false`, no login; `authenticator` can log in; `postgres` **not** superuser but `bypassrls = true`; `supabase_admin` superuser |

All probe objects were removed afterwards (`leftover_roles = 0`,
`leftover_tables = 0`), so the disposable database is back to its initial
schema. An earlier attempt that used `SET ROLE` failed because `postgres` has
`createrole` but not `superuser`; that attempt was discarded rather than
reported as a pass, and the policy was re-proved with a real `NOBYPASSRLS` role.

### 15.5 Studio and API over HTTP (§14 step 5)

| URL | Result |
| --- | --- |
| `http://127.0.0.1:54323` | **200**, 52 949 bytes, `<title>Supabase</title>` |
| `http://127.0.0.1:54323/project/default` | **200** |
| `http://127.0.0.1:54321/rest/v1/` (with the project `apikey`) | **200**, 2 160-byte OpenAPI document |
| `http://127.0.0.1:54321/auth/v1/health` | **200**, `{"version":"v2.199.0","name":"GoTrue",…}` |

### 15.6 Stop and state preservation (§14 step 6)

- `npx --yes supabase@3.6.0 stop` → "Stopping containers… Stopped supabase local
  development setup. Local data are backed up to docker volume." (no
  `--no-backup`, no destructive flag).
- After the stop: `docker ps -a` container count **0**; `docker volume ls
  --filter label=com.supabase.cli.project=symposium-db-environment-test` still
  lists **`supabase_db_…`, `supabase_edge_runtime_…`, `supabase_storage_…`**;
  nothing listens on 54320–54330. The data volumes are intact.

### 15.7 Findings that matter for later milestones

- **`postgres` is not a superuser** in this image (`rolsuper=false`,
  `rolbypassrls=true`, `rolcreaterole=true`). It bypasses RLS, so an RLS test
  run as `postgres` proves nothing, and `SET ROLE`/`DROP OWNED` are refused.
  BE-01's RLS and pgTAP fixtures must connect as a dedicated `NOBYPASSRLS` role
  (or use `supabase_admin` deliberately) and assert policies from that role.
- **`supabase status` prints `Not linked.`** even with a healthy local stack: it
  refers to hosted linking, not local readiness. Do not read it as a failure.
- **`vector` restarts on Windows.** The CLI warns: "Analytics on Windows
  requires Docker daemon exposed on tcp://localhost:2375." `analytics`
  (logflare) stays healthy; only log shipping is affected. This is a documented
  platform limitation, not an environment defect, and needs no BE-01 change.
- **Local services bind `0.0.0.0`.** The CLI's own notice says Studio, pgMeta
  and analytics are unauthenticated locally and API keys are shared defaults.
  They must never be exposed beyond the host or reused as production
  credentials.
- **A 1-row table still seq-scans** (the GIN plan check), so index plans must be
  measured on realistic row counts in BE-01, not on fixtures.
- `gen_random_uuid()` is native in PG 17; `pgcrypto` and `uuid-ossp` are still
  installed if legacy functions are ever needed.

### 15.8 What this pass did not do

- No reinstall of WSL, Docker Desktop or the Supabase CLI; no Windows feature was
  disabled or re-enabled; no firmware/BIOS change.
- No Docker volume was deleted; no `supabase stop --no-backup`, `docker system
  prune` or manual container removal (containers went away only as part of the
  normal `supabase stop`).
- No production table, migration, seed, RLS policy, auth user, storage bucket,
  hosted project or credential was created. No `backend-dev` branch, no merge,
  no push; BE-01 was not started. The existing local commits (`4b02da7` and
  earlier) are preserved and `origin/main` is still `5abe24a`.
- No source code, dependency, lockfile or FE-03A contract was changed.

### 15.9 BE-00 outcome

The **environment portion of BE-00 is now complete and verified**: WSL 2,
Docker Desktop with a Linux engine, the Supabase CLI, the local PostgreSQL 17
stack, UUID/JSONB (including exact LaTeX backslashes), foreign keys,
transactions, RLS and Studio all behave as required. BE-01 is still **not**
started: the remaining entry criteria in §10 that are outside this environment
(FE-03A merged, ADR 0004 approved, shared contract frozen, `backend-dev`
created from the approved baseline) are unchanged.

---

## 0. Summary of what changed in BE-00

| Change | Reason |
| Change | Reason |
| --- | --- |
| Copied `SYMPOSIUM_FRONTEND_GUIDE.md`, `SYMPOSIUM_DATABASE_GUIDE.md` and `SYMPOSIUM_INTEGRATION_CONTRACT.md` into `docs/` | Coordination step 1 of the development kit: System 1 and System 2 must read the same contract from the same repository. Existing dossier, master plan, ADRs, `AGENTS.md` and development log were preserved. |
| Added `.env.example` (names only, no values) | Backend prerequisites need a documented, secret-free template; `SYMPOSIUM_MASTER_PLAN.md` §10 requires one. |
| Changed `.gitignore` so `!.env.example` is tracked | The existing `.env*` rule would have ignored the template the master plan requires. |
| Added this document and a BE-00 entry in `docs/DEVELOPMENT_LOG.md` | Required milestone reporting. |

Explicitly **not** done: no PostgreSQL schema, no migrations, no `supabase/`
directory, no Supabase project, no auth, no dependencies installed, no provider
integration, no Git repository initialised, no branch created, no commit, no
push, no deployment.

The three copied guides are the **proposed** v1.0 baseline. They are not yet
accepted: integration contract C01/C07 requires a new owner-approved ADR
(expected ADR 0004, assigned to FE-03A) before the revised sequence is
authoritative. Until that ADR exists, ADR 0003 and the master plan roadmap
remain the recorded state.

---

## 1. Repository understanding

### 1.1 Layout as received

```text
C:\Users\anshu\OneDrive\Desktop\genhacks\
  package-lock.json                  # stray 87-byte empty lockfile (not part of the app)
  Symposium-main\
    Symposium-main\                  # actual app root (package.json lives here)
      AGENTS.md, README.md, .gitignore, package.json, package-lock.json
      src\                           # Next.js App Router application
      docs\                          # dossier, master plan, log, ADRs, 3 coordinated guides
      node_modules\, .next\          # pre-installed build artifacts
  Symposium_Frontend_Database_Kit\   # source of the three coordinated guides
    START_HERE.md, docs\
```

There is **no `.git` directory anywhere under `genhacks`** and no remote
configuration, so the Git history, branches and the claimed shared-contract
baseline commit (`d3db28d…` per the guides) cannot be inspected on this machine.

### 1.2 Application as implemented (FE-02)

- Root Next.js 16.5.1 App Router application, React 19.3.1, TypeScript strict,
  Tailwind CSS 4 via `@tailwindcss/turbopack`, vendored shadcn/ui-style
  primitives, Geist, Lucide, `@xyflow/react` 12, Zustand 5, Vitest 3.
- Routes: `/` (307 → `/playground`), `/playground`, `/notes`, `/checklist`,
  `/profile`, `/settings`, `/_not-found`, `/icon.svg`. Only Playground is
  functional; Notes, Checklist, Profile and Settings are scaffolds.
- `src/domain/graph.ts` holds renderer-neutral `Observation`,
  `SelfObservation`, `Connection`, `SelfString`, `GraphDataset`, `GraphLayout`,
  `GraphNode`, `GraphEdge`, `GraphSelection`. `src/domain/graph-projection.ts`
  builds the projection and resolves inspector selections.
- `GraphRepository` (`src/features/playground/data/graph-repository.ts`) is a
  **synchronous, read-only** seam implemented by an in-memory repository over the
  14-node / 13-relationship synthetic fixture.
- `playground-canvas.tsx` resolves dataset → projection → React Flow elements at
  **module scope** (lines 31–37), i.e. not reactive and not async.
- No `src/application/`, `src/adapters/`, `src/server/`, `supabase/`, auth,
  database client, Zod schema, IndexedDB adapter, TipTap editor or provider
  adapter exists.

### 1.3 Product model in one paragraph

Symposium is a private, cross-dimensional heuristic learning workstation. Formal
Observations and unstructured Self-Observations are node kinds; structured
Connections and freeform Self-Strings are relationship kinds, each with its own
workspace and identifier. Formal entities may carry AI-generated Stage 1
(problem/context) and Stage 2 (solution/mechanism/evidence) research; Stage 2 is
private to the workspace and must not reach a browser until an explicit
per-user, per-revision reveal. Personal entities never require AI, and raw
personal content is never overwritten by generated text. All content is private
by default; PostgreSQL (Supabase) is the single production database, with
Supabase Auth, private Storage, RLS, durable jobs and later Groq/Exa adapters.

---

## 2. Git state

| Item | Actual |
| --- | --- |
| Git binary | `git version 2.55.0.windows.5` |
| Repository metadata | **Absent** — `fatal: not a git repository` from every directory |
| Current branch / commit | **Cannot be determined** |
| Remotes / fetched refs | None |
| Working tree | Not version-controlled |
| Branch `main` / `frontend-dev` / `backend-dev` | Do not exist locally |

Consequences:

- BE-00 task 12 ("inspect FE-03A on stable main") could not be performed through
  Git. It was answered from the working tree instead (see §7).
- Task 14 ("establish `backend-dev` from the approved shared-contract baseline")
  was **not** performed. Creating a branch requires a committed baseline and a
  remote; initialising a fresh repository with unrelated history would fabricate
  the baseline and risk a later impossible merge with the real GitHub history.
- No commit could be made for this milestone. The edits in §0 exist only in the
  working tree.

Required remediation (owner action, before BE-01):

1. Clone the real GitHub repository (or restore the `.git` directory) into a
   path that is not inside OneDrive, e.g. `C:\dev\symposium`.
2. Verify `git log` contains the FE-02 milestone and the guide baseline commit.
3. Confirm that `frontend-dev` contains FE-03A once it is merged, and that
   `main` is the approved shared-contract baseline.
4. Only then create `backend-dev` from `main` and commit BE-00's documentation
   changes there.

---

## 3. Development environment status

| Tool | Required for | Actual on this machine | Status |
| --- | --- | --- | --- |
| Windows | host | Windows with PowerShell 5.1 | OK |
| Git | version control | 2.55.0.windows.5 | OK |
| Node.js | app, tests, tooling | **v26.15.0** | OK (README requires ≥ 20.9) |
| npm / npx | install, scripts | **11.21.3** | OK |
| Project dependencies | FE-02 / FE-03A | present in `node_modules`; lockfile in sync (`npm ci --dry-run`: “up to date”) | OK |
| Docker Engine / Docker Desktop | local Supabase stack | **not installed**; no Docker service | **MISSING** |
| WSL 2 | Docker Desktop backend on this host | **not installed** (`wsl.exe` exists but reports “The Windows Subsystem for Linux is not installed”) | **MISSING** |
| Supabase CLI | migrations, `db reset`, pgTAP, type generation | not installed globally; **`npx supabase@latest --version` → 3.6.0** (exit 0) | PARTIAL — CLI runs, stack needs Docker |
| PostgreSQL client (`psql`) | local inspection | **not installed** | **MISSING** |
| pgTAP | DB tests | not present | **MISSING** (arrives with local DB) |
| Winget | optional installer | present | available |
| Chocolatey | optional installer | absent | not needed |
| Disk space | Docker images + DB | **≈ 291 GB free** on `C:` | OK |

The frontend itself runs on this system: lint, typecheck, 24 unit tests, a
production build and a production server smoke test all passed (§8), and an
existing `next dev` server is serving the app on `http://localhost:3000`.

The environment cannot yet run the database layer: the Supabase CLI resolves
through `npx` (3.6.0), but `supabase start` requires a container runtime, and
Docker Desktop on this Windows host requires WSL 2 (or Hyper-V). Neither Docker
nor WSL is installed. Installing them is a machine-level change (administrator,
possible reboot, multi-GB download) and was therefore **not** attempted without
owner approval. No paid or hosted Supabase project was created.

---

## 4. Installed and missing dependencies

### Confirmed installed (unchanged by BE-00)

`next@16.5.1`, `react@19.3.1`, `react-dom@19.3.1`, `@xyflow/react@^12.12.1`,
`zustand@^5.1.0`, `geist@^1.10.0`, `lucide-react@^1.91.0`, Radix dialog /
separator / slot / tooltip, `class-variance-authority`, `clsx`,
`tailwind-merge`, `tw-animate-css`, `tailwindcss@4.3.3` +
`@tailwindcss/turbopack`, TypeScript 5, ESLint 10 + `eslint-config-next@16.5.1`,
`vitest@^3.2.4`.

### Deliberately not installed yet

| Dependency | Needed by | Owner milestone |
| --- | --- | --- |
| `zod` | canonical DTO/content schemas | FE-03A |
| `idb` (or equivalent thin wrapper) | IndexedDB demo adapter | FE-03A |
| `@tanstack/react-query` | async persisted resources | FE-03A |
| `katex` + renderer | math display | FE-03A/FE-04 |
| `@tiptap/*` | rich text editor | FE-04/FE-08 |
| `@supabase/supabase-js`, `@supabase/ssr` | auth/API clients | BE-02 |
| `supabase` CLI | migrations/tests | BE-01 (with Docker) |
| `pgTAP` extension | SQL security tests | BE-01 |
| `playwright` | browser/security E2E | FE-03A/FE-12/QA-01 |

No dependency was added in BE-00. Adding any of the above now would change the
frontend's install and build without the FE-03A contract in place.

### Install observations

- `npm ci --dry-run` completed (“up to date in 3s”), so `package-lock.json`
  agrees with `package.json`.
- npm reports a **peer-dependency warning**: `eslint-plugin-react@7.37.5` (via
  `eslint-config-next@16.5.1`) declares `eslint ^3 … ^9.7` while ESLint 10 is
  installed. Lint currently exits 0; this is a reproducibility risk for CI, not
  a BE-00 blocker.
- npm 11 reports that `esbuild@0.28.2` has an install script not covered by
  `allowScripts`. Vitest works with the current tree because the binary is
  already present. A full `npm ci` reinstall later succeeded in place (453
  packages); a clean-checkout clone install on the agreed Node LTS is still
  recommended before CI is relied on.

---

## 5. Database architecture assessment

### 5.1 What the guides propose

- One PostgreSQL database (Supabase). Schemas: `public` for ordinary scoped
  resources (RLS + explicit grants), `private` for revisions, sources, reveals,
  credentials, jobs, cache, quotas and audit. `private` must not be exposed
  through the Data API.
- `auth.users` remains Supabase-managed; `profiles`, `workspaces` and
  `workspace_members` are provisioned transactionally on signup. One owner role
  and one personal workspace per account for the first release.
- Tenant pattern for every private entity: `workspace_id NOT NULL`, UUID PK,
  `UNIQUE(workspace_id, id)` plus **composite tenant foreign keys**, so a service
  bug cannot create a cross-workspace reference. Actor identity always derives
  from the verified session, never from a request body.
- Graph: `observations` (kind `standard`/`self_observation`, origin
  `manual`/`ai_generated`/`self_observation`, `raw_context` only for personal
  rows), `connections` (kind `structured`/`self_string`, optional title /
  rationale / bounded style JSON), `connection_members` with `ordinal` and an
  atomic membership transaction. No persisted UIKit/React Flow geometry.
- Research: private `observation_revisions` / `connection_revisions` holding
  `stage1` / `stage2` JSONB, `provenance` and `schema_version`; immutable once
  published; per-user `observation_reveals` / `connection_reveals` bind user +
  entity + revision. No Stage 2 without Stage 1.
- Layouts: `graph_layouts` + `graph_layout_positions`, unique per
  `(workspace_id, user_id, view_key)`, versioned, changed positions only.
- Notes/tasks/collections/attachments use typed junction tables, versioned
  optimistic concurrency and private Storage with server-generated object keys.
- AI: durable `generation_jobs`, `generation_cache`, `suggestions`,
  `usage_logs`, `quota_reservations`, `idempotency_records`; the queue carries a
  job ID only; leases/fencing, bounded retries, atomic publication.
- Security: RLS on every exposed table, a `private.is_workspace_member()` helper,
  fixed `search_path` for `SECURITY DEFINER`, explicit grants/revokes, no
  service-role in the browser, reveal only after an explicit authorized POST.

This is a sound PostgreSQL-native design for the product invariants. It is a
**blueprint, not executable SQL** — the guide says so explicitly. No table,
constraint, policy or index exists yet, and none was created in BE-00.

### 5.2 Implementation points to prove in BE-01 (not resolved by reading)

1. **Circular revision pointer.** `observations.active_revision_id` and the
   revision table's `(workspace_id, id)` key create an insert-order cycle. The
   migration must create the base table without that FK, add the composite FK
   after both tables exist, and publish in the order base → revision → pointer.
2. **Member cardinality.** “Exactly two” / “at least two” distinct members cannot
   be a plain row CHECK. It needs a deferred constraint trigger (or a locked
   RPC) covering insert/update/delete, kind changes, cascades and concurrent
   writers.
3. **RLS helper recursion.** `private.is_workspace_member(uuid)` must not query a
   table whose policy calls itself; prove it with the two-user fixture.
4. **Privileges vs schema.** A non-exposed schema is not authorization. Verify
   `REVOKE`/`GRANT` for `anon` and `authenticated`, including default privileges
   and function execution.
5. **JSONB bounds.** Add DB-level size/depth guards where practical; Zod remains
   the primary validator. Exact LaTeX strings must survive JSONB round-trip
   (backslashes are preserved by `jsonb`, not by naive string escaping).
6. **Stage 2 gating.** RLS is row-level. Detail reads must go through a server
   authorization path that builds the allowlisted `Learning` DTO; never project
   a raw row or spread it into API output.
7. **Layout math.** `double precision` coordinates need finite/bounded checks;
   layout updates are patches with `expectedVersion`.
8. **Queue pattern.** Choose and prove either transactional enqueue or a durable
   outbox during AI-01; do not assume queue/DB atomicity.
9. **Index set.** Composite FK indexes, `(workspace_id, updated_at, id)` cursors,
   membership in both directions, layouts, revisions and job state all need
   measured plans, not assumptions.
10. **Archive policy.** The guide's “archive the node and all incident
    relationships” contradicts the master plan's “remove invalid relationships”
    (§5.2). This is an open owner decision before FE-03B / BE-03.

### 5.3 Milestone grouping that follows from the guide

`001` identity/workspace → `002` graph base + constraints + RLS → `003` private
revision/source/reveal skeleton → later groups extend without re-creating
tables. Actual files must use CLI timestamp names under `supabase/migrations/`,
with pgTAP under `supabase/tests/` and a deterministic two-user `seed.sql`.

---

## 6. Frontend compatibility assessment

The backend must conform to the shared application contract, not the other way
round. On this working tree the frontend still implements the FE-02 model, and
several of its shapes are **known to differ** from contract C03/C04. Every
difference below is scheduled for FE-03A; none was changed by BE-00.

| Area | FE-02 working tree | Contract / database | Consequence |
| --- | --- | --- | --- |
| Repository | `GraphRepository.loadDataset(): GraphDataset` — synchronous, module-scope call | Async application ports with typed arguments, optional `AbortSignal`, loading/error states | FE-03A must introduce `src/application/ports` + adapter composition before any HTTP repository can plug in. |
| Identifiers | Fixture strings (`obs-light`, `CN-01`, `layout-synthetic-canvas`) | UUID strings; `CN-01`/`SS-01` are display aliases only | FE-03A must migrate fixtures, layout keys, selections and tests together. |
| Dimensions | Closed union of five literals | Open-ended nullable string (existing five are suggestions) | Type must widen before DB `dimension text` accepts anything else. |
| Node text | `description` used for formal summary *and* personal raw text | `safeSummary` for safe previews; personal raw text separate (`rawContext`, RichDoc) | Graph previews must never use personal raw text as a formal summary. |
| Node/relationship meta | No `status`, `version`, `activeRevisionId`, `tags` validation | `draft/ready/archived`, positive `version`, nullable `activeRevisionId` | Optimistic concurrency and archive state cannot be modelled yet. |
| Self-String title | Required `string` | Nullable with a render fallback label | FE-03A must relax the type and adapter. |
| Relationship membership | `memberIds: string[]` unordered; no cardinality guard | `connection_members.ordinal`; 2 for self-string, ≥2 for structured, distinct | Ordering and cardinality must be enforced in FE-03A types/tests and later by DB triggers. |
| Graph layout | Single `layout` with `id`, positions, viewport; no version or view key | Per `(workspace,user,view_key)` layout, `version`, `pinned`, patched positions | FE-02 positions are session-only; FE-03A/FE-03B must add versioned per-view persistence. |
| Graph DTO | `GraphDataset` arrays + `GraphNode.summary` + `relationshipCount`; edges derived pairwise | Safe `GraphNodeDTO` (`linkCount`) + `GraphLinkDTO` with `memberIds`, counts, cursor | Adapter must map DTOs → projection; UI must not read fixtures directly. |
| Reveal | No Stage 1/2 model at all | Discriminated `Stage2Projection` (`not_generated` / `locked` / `revealed`); per-user, per-revision reveals | No leak exists today only because no research exists; the gated DTO must be built in FE-03A/FE-06 and BE-04. |
| Math/rich text | No document wrapper, no KaTeX, no TipTap | `RichBlocks` and `RichDoc` with `schemaVersion: 1`, original LaTeX strings | FE-03A must add Zod schemas and round-trip tests; backend stores JSONB unchanged. |
| Validation | None beyond TypeScript | Zod canonical runtime DTOs + DB checks | FE-03A owns FE-side validation; BE duplicates server-side. |
| Users/workspaces | No identity or workspace concept | `auth.users`, `profiles`, `workspaces`, `workspace_members` | Every backend entity must be workspace-scoped; the frontend only sees safe DTOs. |

What is already compatible and must be preserved:

- Entity vocabulary (Observation, Self-Observation, Connection, Self-String) and
  the C03 kind mapping intent (`observation↔standard`,
  `self-observation↔self_observation`, `connection↔structured`,
  `self-string↔self_string`).
- Renderer-neutral domain layer (no React Flow in `src/domain`), the adapter
  boundary, and pairwise projection of n-ary relationships with one shared
  relationship ID.
- Monochrome visual rules from ADR 0001/0002 (the database `style` JSON is
  restricted to approved grayscale tone/weight/dash, no raw CSS).
- The synthetic 14-node / 13-relationship seed that FE-03A must reproduce with
  UUIDs and safe DTOs.

---

## 7. Identified risks and inconsistencies

### 7.1 Blocking coordination gaps

1. **FE-03A is not started.** The working tree contains no `src/application/`,
   no `src/adapters/`, no Zod schemas, no UUID fixtures and no updated domain
   contract. `docs/DEVELOPMENT_LOG.md` still ends at FE-02 and recommends M01;
   ADR 0003 still schedules M01 next. BE-01 is therefore blocked by the explicit
   instruction not to proceed until FE-03A is completed, verified and merged.
2. **No Git baseline.** See §2. Branch protocol, commits and contract-baseline
   verification are impossible until the repository is restored.
3. **No container runtime.** The Supabase CLI resolves via `npx` (3.6.0), but a
   local stack, migrations, pgTAP and the FE-03A compatibility spike cannot run
   without Docker/WSL (or an approved alternative PostgreSQL). This blocks BE-01
   regardless of FE-03A.
4. **ADR 0004 does not exist.** The three guides propose superseding ADR 0003's
   sequence and adopting contract v1.0; C01/C07 require owner approval recorded
   in a new ADR. Until then the contract is a proposal, not an accepted baseline.

### 7.2 Documentation conflicts (recorded, not silently resolved)

| # | Conflict | Resolution path |
| --- | --- | --- |
| 1 | Master plan §3.3 proposes violet/blue/teal; ADR 0001 mandates strict monochrome. | Already resolved by ADR 0001 (accepted); guides honour grayscale. No action. |
| 2 | Master plan §4.2 proposes a pnpm monorepo (`apps/web`, `apps/worker`, `packages/*`); the repository is one npm Next.js app. | ADR 0003 defers the workspace until the worker exists. Needs an ADR before AI-01, not before BE-01. |
| 3 | Master plan §11 and DEVELOPMENT_LOG schedule M01 next; the guides schedule FE-03A → … → FE-12 before BE-01. | ADR 0004 (FE-03A deliverable) must record the owner-approved sequence. Sequence only; no data/security change. |
| 4 | Master plan §5.2 says an under-cardinality relationship is removed; DB guide D03 archives the node and all incident relationships. | Owner decision required before FE-03B/BE-03; document the chosen policy in an ADR and tests. |
| 5 | `.gitignore` ignored `.env.example` while the master plan requires a committed template. | Fixed in BE-00 (`!.env.example`). |
| 6 | DB guide vocabulary uses `standard`/`structured`; the UI uses “Observation”/“Connection”. | Intentional C03 mapping. Must be tested in FE-03A and again in BE-01; never mixed inside components. |
| 7 | Next.js config enables `cacheComponents` and `partialPrefetching`; Stage 2 must never be prefetched or cached. | BE-04 must prove no-store/no-prefetch and no locked content in RSC payloads or route caches; FE-03A/FE-04 must use client-side reveal fetches only. |
| 8 | `README.md`/`DEVELOPMENT_LOG.md` state “no backend, authentication or persistence”, while `docs/` now also contains the backend guides. | Expected: the guides are specifications. README will be updated by the milestones that implement them; BE-00 did not rewrite frontend status. |

### 7.3 Environment and operational risks

- **OneDrive path.** The repository sits under `OneDrive\Desktop`. Sync can lock
  files, inflate `node_modules`/`.next` and slow Docker volumes. Move the repo
  and the Docker data root outside OneDrive before BE-01.
- **Double nesting.** `genhacks\Symposium-main\Symposium-main` is the app root;
  the outer folder adds no value and confuses tooling and Git. Flatten on
  re-clone.
- **Stray parent lockfile.** `genhacks\package-lock.json` makes Turbopack infer
  the workspace root one level too high; every build prints a warning. Removing
  the stray file (outside the app) silences it. Not deleted in BE-00 because it
  is outside the repository and may belong to the owner's workspace.
- **Node 26 / Next 16 / ESLint 10** are recent; the peer warning (§4) and
  `allowScripts` behaviour must be validated in CI before gates are trusted.
- **Disk space** was ≈ 291 GB free on `C:` at inspection time; recheck before
  pulling Docker images or seeding large fixtures.
- **Credential exposure.** No secrets are present in the repository; `.env*` is
  ignored except the names-only template. No service-role client exists in
  browser code. This must remain true when BE-02 adds Supabase clients.

---

## 8. Actual verification results

Environment: Windows, PowerShell 5.1, Node v26.15.0, npm 11.21.3, Git
2.55.0.windows.5, repository at
`C:\Users\anshu\OneDrive\Desktop\genhacks\Symposium-main\Symposium-main`,
2026-12-13.

| # | Command | Actual result |
| --- | --- | --- |
| 1 | `git status` / `git branch -a` / `git log` | `fatal: not a git repository` (exit 1) in every directory under `genhacks`; no `.git` found by recursive search |
| 2 | `node --version` | `v26.15.0` |
| 3 | `npm --version` / `npx --version` | `11.21.3` / `11.21.3` |
| 4 | `git --version` | `2.55.0.windows.5` |
| 5 | `docker --version` | command not recognised; no Docker service installed |
| 6 | `npx --yes supabase@latest --version` | **3.6.0**, exit 0 (CLI is obtainable through npx; no global install) |
| 7 | `wsl --status` | “The Windows Subsystem for Linux is not installed” |
| 8 | `Get-Command psql` | not found |
| 9 | `npm ci --dry-run` | exit 0, “up to date in 3s”; peer warning (eslint 10 vs `eslint-plugin-react` ≤9.7) and `allowScripts` warning for `esbuild@0.28.2` |
| 10 | `npm run lint` | **exit 0**, no findings |
| 11 | `npm run typecheck` (`tsc --noEmit`) | **exit 0**, no diagnostics |
| 12 | `npm test` (`vitest run`) | **exit 0**, 4 files / **24 tests passed**, 1.55 s |
| 13 | `npm run build` (`next build`, Turbopack) | **exit 0**; static routes `/`, `/_not-found`, `/checklist`, `/icon.svg`, `/notes`, `/playground`, `/profile`, `/settings`; one warning that Turbopack inferred the workspace root as `genhacks\` because of the stray parent lockfile |
| 14 | `next start -p 3214` + `curl` per route | `/` → **307**, `/playground` → **200**, `/notes` → **200**, `/checklist` → **200**, `/profile` → **200**, `/settings` → **200**, `/nope` → **404**, `/icon.svg` → **200**; server stopped afterwards |
| 15 | Existing `next dev` server on port 3000 | `/` → 307, `/notes` → 200, `/nope` → 404; the server was already running and was left untouched |
| 16 | `npm ci` (full reinstall after launch failure) | **exit 0**, “added 453 packages in 2m”; same peer/`allowScripts` warnings. `node_modules/@next/env` had been corrupted (only `dist`, no `package.json`), which made the pre-existing dev server return 500; the reinstall restored it. |
| 17 | Relaunched `next dev` on port 3000 | Ready in 1.3 s; `/` 307, `/playground` 200, `/notes` 200, `/checklist` 200, `/profile` 200, `/settings` 200, `/nope` 404, `/icon.svg` 200. Headless Chrome DOM dump of `/playground` shows the graph-counts label “14 nodes · 13 edges”. |

Not run in BE-00, and therefore not claimed:

- No clean-checkout `npm ci` (only a dry run).
- No browser interaction/CDP pass (no UI code was changed; FE-02's recorded
  browser verification stands).
- No PostgreSQL, Supabase, pgTAP, RLS or migration test — the tooling is absent.
- No hosted project, no provider call, no credential use.
- No Git commit, branch, fetch or push.

---

## 9. Outstanding prerequisites

Ordered by dependency; all are owner- or environment-level, not code.

1. **Restore version control.** Clone/restore the GitHub repository, verify the
   FE-02 baseline and the guide commit, keep `main` protected, and create
   `backend-dev` only after the contract baseline is approved. Move the working
   copy out of OneDrive and flatten the double nesting.
2. **Complete FE-03A on `frontend-dev`, verify and merge.** It must deliver the
   async ports, UUID fixtures, C03/C04 schemas, IndexedDB adapter, reactive
   loader, typed errors, locked Stage 2 projection and contract tests, plus ADR
   0004 recording the approved sequence. BE-01 must not start before this.
3. **Provide a local database runtime.** Either (a) install WSL 2 + Docker
   Desktop (administrator, reboot, several GB) and pin the CLI (3.6.0 resolves
   today via `npx`), or (b) approve an alternative disposable local PostgreSQL
   for the compatibility spike. A hosted Supabase project requires separate
   paid-service approval and must not be created under BE-00.
4. **Approve the open decisions** before the milestones that need them:
   archive vs remove for under-cardinality relationships (FE-03B/BE-03);
   monorepo/worker layout (AI-01); credential-encryption key management
   (BE-06/AI-01); env variable names (BE-02).
5. **Establish CI.** No `.github/workflows` exists. BE-00 did not add CI because
   the repository has no verified remote. CI must run install, lint, typecheck,
   unit tests, build and later DB/Playwright gates.
6. **Validate a clean install and supported runtime.** Re-run `npm ci` from a
   clean checkout on the agreed Node LTS, confirm the esbuild install-script
   policy, and record the supported Node version (README says ≥20.9, developed
   on 26).
7. **Confirm capacity/budget assumptions** (Supabase plan, Storage, AI units,
   region, privacy/terms) before any hosted provisioning; not a BE-00 task.

---

## 10. Readiness for BE-01

**Verdict: not ready.** BE-00 is complete as an inspection and preparation
exercise; BE-01 (PostgreSQL schema and migrations) must not begin yet.

| Entry criterion for BE-01 | Status |
| --- | --- |
| FE-03A completed, verified and merged into `main` | **No** — not started |
| ADR recording the revised sequence and contract v1.0 approved | **No** — ADR 0004 pending (FE-03A deliverable) |
| Git baseline verified; `backend-dev` created from `main` | **No** — no repository metadata |
| Local Supabase (Docker) or approved PostgreSQL available | **Yes** — see §15: WSL 2, Docker Desktop engine 29.10.1 and Supabase CLI 3.6.0 run the local PostgreSQL 17.12 stack (verified through the container's `psql`; no host `psql` needed) |
| Shared contract C03/C04/C05 frozen for backend implementation | **No** — still “proposed v1.0” |
| Documentation baseline present in `docs/` | **Yes** — three guides copied |
| Frontend build/test baseline verified on this machine | **Yes** — lint 0, typecheck 0, 24/24 tests, build 0, routes smoke-tested |
| Secret-free environment template | **Yes** — `.env.example`, no values |
| Repository understanding and architecture assessment | **Yes** — this document |

Recommended next action: the owner restores the Git repository and assigns
FE-03A (frontend system). System 2 stays at the BE-00 boundary and performs no
schema, auth, provider or deployment work until FE-03A is complete, verified
and merged. (The local database runtime criterion is now satisfied — see §15.)
