# Symposium — FE-07-R1 Scenario P Targeted Baseline Comparison

- **Date:** 2026-12-25
- **Branch:** `frontend-ui-redesign` (closeout investigation; no visual changes)
- **Baseline compared:** `frontend-dev` at `7df417cb36244ee1d4f786684e61def0b2706a7957aadb128c603dcfe7dd2ed7` (previous accepted frontend)
- **Redesign compared:** `frontend-ui-redesign` at `5430592432d149a148a28d6c41111269e4d2d37b5de5d3aea39946346f389d07`
- **Purpose:** determine whether the `verify:fe07-r1` Scenario P performance failures observed on 2026-12-25 were introduced by the redesign.
- **Thresholds:** all existing FE-07-R1 thresholds unchanged — `initialBoundedViewMs ≤ 2000`, `incrementalPageMs ≤ 1000`, `focusReadyMs ≤ 1000`, `panDisplacementPx ≥ 20`, `panFps ≥ 45`, `panP95FrameMs ≤ 22`.
- **Raw logs (outside repo):** `../Symposium-Verification-Evidence/ui-redesign/perf-comparison/{compare-baseline-1,compare-baseline-2,compare-redesign-1,compare-redesign-2}.log`

## 1. Method (equivalent conditions)

1. Verified `frontend-dev` is an ancestor of `frontend-ui-redesign` and the working tree was clean.
2. Created a **detached temporary worktree** of baseline `7df417c` (`Symposium-baseline`, no branch created, removed afterwards). Dependency manifests are identical between the two commits (`package.json` differs only by the added `verify:ui-redesign` script; `package-lock.json` unchanged), so `node_modules` was copied into the worktree for an independent Turbopack build.
3. Built both commits with `npm run build` and served production builds: baseline on `http://localhost:3101`, redesign on `http://localhost:3100`.
4. Ran one isolated measurement runner (generated from the unchanged `verify-fe07-r1.mjs` Scenario P body and helpers) alternately against both servers: **B1 → R1 → R2 → B2**. The only difference from Scenario P was that threshold comparisons were recorded into a list instead of aborting the loop, so all three workloads (100/500/1000 nodes; 190/950/1900 canonical relationships; 200/1000/2000 rendered segments) produced comparable numbers even when a metric exceeded a threshold. The temporary runner was deleted after the runs; no repository script, threshold, workload, fixture or selector was changed.
5. Machine: Windows 11 10.0.26300, Intel i7-14700HX / 28 logical CPUs / 16 GB RAM, Node v26.15.0, installed Chrome (headless channel). The two rounds ran during different background-load conditions (as noted below); no other heavy verification command was run concurrently.

## 2. Results

| Run | Branch | Nodes | Initial ms | Incremental ms | Focus ms | Pan FPS | Pan p95 ms | Full-load ms | Threshold failures |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| B1 (quiet) | baseline `7df417c` | 100 | 465.7 | 643.8 | 248.3 | 100 | 13.9 | 585.8 | none |
| B1 | baseline | 500 | 354.9 | 626.6 | 313.3 | 105 | 13.9 | 8,545.1 | none |
| B1 | baseline | 1000 | 409.0 | 583.9 | 947.0 | 97 | 16.1 | 19,352.6 | none |
| R1 (quiet) | redesign `5430592` | 100 | 371.6 | 587.2 | 208.0 | 103 | 8.5 | 558.0 | none |
| R1 | redesign | 500 | 375.7 | 584.7 | 371.9 | 107 | 8.2 | 8,077.4 | none |
| R1 | redesign | 1000 | 395.8 | 554.0 | **1171.4** | 110 | 8.1 | 18,617.4 | focusReadyMs |
| R2 | redesign | 100 | 378.8 | 643.6 | 208.0 | 111 | 13.9 | 549.5 | none |
| R2 | redesign | 500 | 377.2 | 612.5 | 397.1 | 124 | 7.2 | 8,278.2 | none |
| R2 | redesign | 1000 | 389.0 | 583.3 | **2454.7** | 119 | 13.8 | 19,033.7 | focusReadyMs |
| B2 (slow window) | baseline | 100 | 851.1 | **1445.2** | 547.6 | 73.1 | **28.4** | 1,012.5 | incremental, pan p95 |
| B2 | baseline | 500 | 1258.0 | **1269.4** | **1021.5** | 73.9 | **34.4** | 19,804.2 | incremental, focus, pan p95 |
| B2 | baseline | 1000 | 957.3 | 971.9 | **1996.8** | 69.9 | **29.3** | 30,490.1 | focus, pan p95 |

All runs reported `COMPARE_CONSOLE_ERRORS 0`. Rendered DOM counts, minimap counts, focus projection (3 nodes / 6 segments at root `80000000-0000-4000-8000-000000000000`) and pan displacement (234 px) matched the Scenario P expectations in every workload.

## 3. Analysis

- **No incremental-view regression from the redesign.** In the quiet window, redesign incremental page expansion was equal or faster than baseline at every size (587.2 / 584.7 / 554.0 ms vs 643.8 / 626.6 / 583.9 ms) and comfortably under the unchanged 1000 ms threshold. Baseline itself exceeded 1000 ms (1445.2 / 1269.4 ms) in the later slow window, while the redesign did not (643.6 / 612.5 / 583.3 ms) — the ordering of slow measurements demonstrates environment drift, not a branch-specific regression.
- **Initial bounded view and panning are equal or better on the redesign.** Initial readings were 371.6–395.8 ms (redesign, both rounds) vs 354.9–465.7 ms (baseline quiet) and 851–1258 ms (baseline slow). Pan p95 was 7.2–13.9 ms on the redesign vs 13.9–16.1 ms on the quiet baseline and 28.4–34.4 ms on the slow baseline. The redesign's Canvas panning does not regress the accepted frame budget.
- **Focus readiness is noisy on both branches.** Redesign measured 1171.4 ms and 2454.7 ms at 1000 nodes (threshold 1000 ms) while baseline measured 947.0 ms in the quiet window and 1996.8 ms in the slow window; baseline also exceeded 1000 ms at 500 nodes (1021.5 ms) in the slow window. With two samples per branch in different background-load windows, the difference is not separable from the same storage/scheduler variance that pushed baseline pan p95 to 34.4 ms and incremental to 1445.2 ms in B2. The Focus query path, bounded warm-up, mock storage and thresholds were not changed by the redesign; the Playground controller extraction and Web integration are the only shared structural changes, and they are not on the Focus data path. This metric remains **unresolved/flaky** and must be reconfirmed in a clean `verify:fe07-r1` run on a quiet machine.
- **Earlier 2026-12-25 failures fit the same pattern.** Baseline was not exempt: its own slower window failed seven threshold checks. The accepted FE-07 closure also documented historical Scenario P flakiness (`1112.7 ms` incremental failure) before controlled clean passes. No redesign-specific performance regression is supported by the paired comparison.

## 4. Conclusion and action

- **Measurable redesign regression:** not established by the targeted comparison. No application-code performance correction was made (per assignment: only make the minimum necessary correction if a regression is demonstrated). Thresholds, workloads and the accepted Canvas implementation remain unchanged; the existing Canvas remains the default graph experience.
- **Remaining gate:** a clean full `verify:fe07-r1` run (post-merge result recorded in the verification report / final report). If it fails only on the environment-sensitive metrics above, the integrated local frontend checkpoint is reported as provisional for that suite rather than lowering thresholds or claiming a pass.
- **Deferred by owner:** further Web graph aesthetic improvements are explicitly deferred; the owner has completed visual inspection. No additional visual redesign was undertaken in this investigation.
