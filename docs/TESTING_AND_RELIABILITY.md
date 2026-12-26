# Testing and reliability

[Documentation home](README.md)

## Verification snapshot

The documented integrated source checkpoint is `ca69d2c` (Exa removal; Groq-only AI integration). The following results were reported by the project team for this checkpoint.

| Check | Reported result |
| --- | --- |
| Automated tests | 693 passed; 8 skipped |
| Test files | 98 passed; 3 skipped |
| Focused tests affected by provider removal | 163 passed across 15 files |
| TypeScript | Passed |
| ESLint | 0 errors; 25 existing warnings |
| Demo-mode production build | Passed |
| API-mode production build | Passed |
| GitHub Actions CI #60 | Passed |
| Demo browser smoke test | Provider removal and model-output provenance notice verified |

The skipped tests are not counted as passes. These are checkpoint results, not a claim that later local changes have also passed.

## What the evidence establishes

The automated and browser checks support the implemented application contracts, core demo behavior, desktop interface and build correctness. The project also includes focused coverage for knowledge entities, research revision handling, authorization, persistence, generation contracts and database behavior.

A green CI run is not equivalent to complete live application acceptance.

## Runtime evidence and open issues

| Area | Current assessment |
| --- | --- |
| Demo interaction and local storage | Working in reported demo checks |
| Live API authentication and observation creation | Reported successful HTTP checks in a local integrated environment; manual browser authentication remains unresolved on another machine |
| Live Groq provider | Individual requests succeeded in isolated provider verification |
| Live generation job | Submission and worker claiming reported successful |
| Worker completion | Blocked: a job remained in `generating` without completing |
| Live Stage 1 publication and Stage 2 reveal | Not yet verified end to end |
| Permanent API-mode deletion | Incomplete for the four documented entity types |
| Sponsored live generation | Not enabled in the current integrated runtime |
| Production readiness | Not established |

The local environment also exhibited database function drift that required a local correction. Reproducibility and complete live verification remain necessary.

## Security and source transparency

The source implements server-side authorization, encrypted credential handling, stage-specific research projection and database constraints. These safeguards require runtime verification in API mode. Demo mode simulates account and credential behavior and should not be treated as secure production storage.

Groq is the sole AI provider in the current application. Model-generated explanations are not externally verified. No external source-retrieval capability is claimed. Important information should be checked independently.

## Evaluation limitations

- No measured improvement in learning outcomes has been established.
- The latest usability work focuses on desktop; mobile optimization remains limited.
- The 3D Sphere is experimental and has reduced editing support compared with the classic renderer.
- The dependency audit reported warnings that require review before a production release.
- Complete multi-user, live generation and long-running reliability acceptance remain outstanding.

This submission is best evaluated as an interactive hackathon demonstration with an implemented but not yet fully validated live backend.
