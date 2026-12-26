# Setup guide

[Documentation home](README.md)

## Recommended: run the interactive demo

The quickest way to evaluate Symposium is Demo mode. No Groq key, Supabase account or Docker installation is required.

### Prerequisites

- Node.js 22 recommended (the version used in CI).
- npm and Git.

From the repository root:

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`.

Demo mode is the default in the example configuration. If you already have a local environment file, use a separate local workspace or deliberately select the following settings before starting the demo:

```dotenv
NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=demo
SYMPOSIUM_DEPLOYMENT=development
```

Do not set `SYMPOSIUM_DEPLOYMENT=production` with Demo mode; the application intentionally rejects that combination.

To run a production-optimized local build:

```bash
npm run build
npm run start
```

## API mode — technical evaluation

API mode is intended for real account, database and AI operations. It is currently a development configuration with outstanding live integration issues. Judges do not need to set it up to explore the demonstration.

Additional prerequisites:

- Docker running with Linux containers.
- Local Supabase infrastructure.
- An authorized personal Groq API key for live generation.

From the repository root, the committed package scripts provide:

```bash
npm run db:start
```

The local Supabase stack initializes the database from the committed migrations and seed. Check the local service URLs and migration status. Do not reset a database containing work you wish to keep.

Create an ignored `.env.local` using the repository's `.env.example` as the configuration reference. Configure API mode, development deployment, the local application origin, database and Supabase URLs, public publishable key, appropriate server-only privileged credentials and versioned credential-encryption keys. Use the same host consistently for browser access and application-origin configuration.

The API base URL must match the current HTTP adapter's endpoint convention; the example configuration describes the same-origin `/api/v1` default. Verify the effective endpoint before troubleshooting login.

Never commit `.env.local`, personal provider keys, Supabase privileged keys or encryption keys. Do not regenerate an encryption key if existing stored credentials depend on it.

Start the application and worker in separate terminals:

```bash
npm run dev
```

```bash
npm run worker:generation
```

Configure an authorized personal Groq credential through the application's actual credential workflow, rather than embedding it in source code.

The database, server and worker must remain running for the live pipeline. Authentication and generation currently require further runtime verification; a successful build alone is not proof that API mode works.

## Verification commands

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

With a local database available, `npm run db:test` runs database tests. The repository also includes focused browser and contract verification scripts.

See [Testing and reliability](TESTING_AND_RELIABILITY.md) for the evidence and limitations of the documented checkpoint.
