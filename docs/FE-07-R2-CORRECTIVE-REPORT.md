> HISTORICAL STATUS (superseded by final controlled verification below): BLOCKED / NOT COMPLETE. Checkpoint `70d29f9` exists; no final acceptance commit existed at that historical measurement. The final FE-07 suite passed, but two subsequent unchanged FE-07-R1 runs failed mandatory performance assertions. Earlier successful evidence below remains historical evidence and does not override these failures.
>
> Final run: 100-node pan p95 38.1ms (limit 22ms), average helper FPS 70.8, displacement 234px; incremental page 921.3ms. Confirmation run: incremental page 1112.7ms (limit 1000ms), pan p95 30.3ms, helper FPS 77.2, displacement 234px. Both selected synthetic root 0 and rendered 3 nodes/6 edge segments (224.4ms and 225ms warm Focus readiness). The confirmation suite stops at `scripts/verify-fe07-r1.mjs:1916`; the preceding run stops at line 1928. These measurements differ substantially from the earlier complete passing run. Low sampled CPU load does not establish the cause; no environmental exemption or performance waiver is claimed. Thresholds remain unchanged. Localized speculative performance optimization is outside this closure scope. Reproduce with the documented production server and `npm run verify:fe07-r1`.
>
> Final FE-07 legacy benchmark: 100/500/1000 nodes paint 990/9753/18744ms, Focus toolbar readiness 872/871/878ms, pan 133.9/121.9/131.7 FPS. It completed all 14 groups. Final lint/typecheck/unit checks passed (0 errors/25 warnings; 370 tests passed, one skipped); production build passed. All affected regressions have passing final results. Node 22 and PostgreSQL shared-contract gates remain outstanding as well.
# FE-07 implementation closure

Baseline: `6456bbb68e9780e281641e7a2f67f0caad4302e68f0e8131149038592c7d1018`, branch `frontend-dev`. This report supersedes earlier unverified completion claims. Accepted BE-05/R1 baseline `45ef5dd` remains an ancestor. No push, merge or FE-08 work.

## Corrections and root causes

- Scenario L expected IndexedDB v7 although the current additive schema is v8. Updated only the version assertion; preservation assertions remain.
- The Sphere toggle inherited `pointer-events: none`; browser hit testing reached the React Flow pane instead. Restored pointer events for child buttons, without forced clicks.
- Independently positioned demo and Sphere overlays occupied overlapping space. A common layout now stacks them with a gap below 1400px and assigns separate grid columns at wider sizes. Normal document flow accounts for wrapping and expanded controls.
- The top-edge assertion incorrectly measured against the document rather than the canvas below the app header. It now subtracts the canvas origin. All overlap assertions remain unchanged.
- Synthetic root 0 can be culled from the React Flow viewport. The benchmark selects it through the existing accessible graph list. Focus pages are loaded through normal bounded continuation UI before timing the warm Focus switch; expected projection uses the explicitly selected root and requires more than one node and nonzero edges. No cache/store injection, reduced workload, forced click or lowered threshold.
- Original FE-07 and FE-03C full-fixture benchmarks predated pagination. They now retrieve all bounded pages through Load more before retaining their original full-count assertions and performance limits.
- Graph counts contained a misencoded separator (`U+00C2 U+00B7`). Restored `U+00B7`, allowing existing exact-text regressions to exercise the display normally.

## Independently executed closure evidence

Production procedure: `npm run build`, `npm run start -- -p 3100`, sequential browser suites. Windows 10.0.26300, Intel Core i7-14700HX, 16108 MB RAM, installed headless Chrome, Node v26.15.0.

- Lint: zero errors, 25 warnings. Earlier 86 warnings included 61 from three untracked review runners. Temporary review runners and prior logs are preserved outside the repository in `../Symposium-verification-evidence/` (historical FE-07 closure logs in `../Symposium-verification-evidence/fe07-closure/`).
- Typecheck and production build: passed.
- Unit tests: 370 passed, one PostgreSQL integration test skipped; 60 test files passed, one skipped.
- `verify:fe07`: completed 14 groups, including populated infinite-query snapshots, canonical IDs, endpoint integrity, populated Query spoiler canaries, migration preservation, themes, keyboard and mobile interaction.
- `verify:fe07-r1`: completed all five groups M-Q, including bounded pagination, scope/layout integrity, migrated paid/cache-hit generation recovery, quota settlement, sources/revisions/reveal state/cache/research/attachment bytes, actual graph readiness and responsive overlays.
- Scenario Q: 390x844, 360x800, 768x1024, 1280x800 and 1440x1000 passed unchanged overlap assertions, normal clicks, unobstructed graph center and Obsidian/Pearl/Sand checks.

| Nodes | Rendered segments | Initial bounded ready ms | Full Canvas loading ms | Warm Focus ms | Focus nodes / segments | Pan FPS (existing helper) | p95 ms | Displacement px |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 200 | 190.9 | 475.5 | 206.9 | 3 / 6 | 106 | 12.2 | 234 |
| 500 | 1000 | 170.0 | 5654.0 | 329.2 | 3 / 6 | 108 | 12.3 | 234 |
| 1000 | 2000 | 190.0 | 12764.1 | 939.1 | 3 / 6 | 112 | 12.3 | 234 |

The 1000-node fixture contains 1900 canonical relationships yielding 2000 rendered edge segments. Focus root is synthetic node 0. Warm Focus excludes prior page retrieval; the complete fixture is loaded in its independently keyed Focus query through UI continuation. Pan sampling, 22ms p95, 45 FPS, 20px displacement and other thresholds remain unchanged. No performance exception is claimed.

Original FE-07 benchmark (different legacy fixture): 100/500/1000 nodes paint 671/8148/7254ms; Focus toolbar readiness 142/167/269ms; pan 158.5/116.7/150.4 FPS. The corrective benchmark above supplies actual nonempty Focus rendering evidence.

## Integration gates

Node 22 GitHub CI remains mandatory; local runs used Node 26. PostgreSQL shared-contract parity remains gated by `SYMPOSIUM_DB_CONTRACTS=1` and a disposable seeded local Supabase/PostgreSQL stack. No new PostgreSQL compatibility pass is claimed. Previously independently verified unchanged pagination/migration/concurrency/privacy/research evidence is retained.

## Affected regression closure

All affected suites passed sequential production-browser execution: regression 18 checks; FE-03B 22; FE-03C 14; FE-03D 24; FE-04 20; FE-04-R1 18; FE-04-R2 8 groups; FE-05 21 groups; FE-06 16 groups; FE-06-R1 6 groups; FE-06-R2 2 groups.

FE-03B initially failed reproducibly because two supposedly unrelated fixtures chose the archive target through first-candidate ordering; archival correctly removed all three incident relationships (15 nodes/13 relationships). The fixture now excludes that target for its independent relationships, preserving its original 15/15 post-archive assertion. Failure diagnostics retain graph/page counts. FE-03C now closes the expanded demo panel normally before requesting pages. Final FE-03C large fixture: 120 nodes/110 relationships, pan 70.5 FPS, drag 52.9 FPS; original thresholds retained.



## Final controlled verification closure (2026-12-22)

Current frontend status: ACCEPTED for frontend closure at commit `42fe7e0a58774cd555ff508e5910247b36466e9da13385bb696db4d4334e044c` (independent review completed 2026-12-22), subject to PostgreSQL shared-contract execution on System 2 and passing Node 22 GitHub CI. Reviewed checkpoint `70d29f98a8ccf3b9f80421d5736b899f7b1f8845c6e7ee119958e7db7898b29f`. One additional clean isolated Scenario P run and two sequential full M-Q suites passed against the production build, with unchanged assertions. Correct cache inspection is `entry.data.pages`; actual Focus root is synthetic node 0 (`80000000-0000-4000-8000-000000000000`), yielding expected 3 nodes/6 segments. Historical failures above remain valid records; cause remains unestablished. No implementation change or waiver. See [complete measurements](verification/fe07-final-closure/RESULTS.md) and [System 2 procedure](verification/fe07-final-closure/POSTGRES-SYSTEM2.md). No push, merge or FE-08.
