# Symposium — Learning Across Dimensions

**An AI-assisted personal knowledge and research ecosystem.**

> Don't just learn. Question, investigate, connect, and discover.

Symposium is a personal knowledge and research platform built around one idea: knowledge becomes more interesting when you connect it. Instead of scattered notes, browser tabs, and bookmarks, Symposium gives every idea its own identity and lets ideas grow through meaningful relationships.

**GenHacks Hackathon · Devpost 2026** · Built by a team of 9.

---

## Table of Contents

- [Overview](#overview)
- [What Symposium Does](#what-symposium-does)
- [How It Works](#how-it-works)
- [Knowledge Exploration](#knowledge-exploration)
- [Research and Productivity](#research-and-productivity)
- [Accounts and Settings](#accounts-and-settings)
- [Technology Stack](#technology-stack)
- [Architecture](#architecture)
- [AI and Learning Infrastructure](#ai-and-learning-infrastructure)
- [Challenges We Faced](#challenges-we-faced)
- [What We Are Proud Of](#what-we-are-proud-of)
- [Everyday Use](#everyday-use)
- [What We Learned](#what-we-learned)
- [What Is Next](#what-is-next)
- [Team](#team)
- [Links](#links)

---

## Overview

We live in a world where information is everywhere. Answers arrive in seconds. But finding an answer is not the same as understanding something.

Symposium exists for the moment you notice something interesting: an unusual pattern in nature, a question about why something works, or a connection between two subjects that seemed unrelated. Those thoughts usually get lost between browser tabs, notes, and bookmarks. Symposium keeps them.

Symposium is not another AI assistant or note-taking app. It is a space where curiosity can grow, personal ideas can be preserved, and knowledge from different fields can come together in one connected network that belongs to you.

---

## What Symposium Does

Symposium organizes knowledge around four entity types. Two hold formal knowledge. Two hold personal thinking.

| Entity | Type | Purpose |
| --- | --- | --- |
| Observations | Formal | Concepts, phenomena, principles, and ideas to explore. |
| Connections | Formal | Structured relationships between multiple Observations. |
| Self-Observations | Personal | Your own ideas, in your own words, kept distinct from added information. |
| Self-Strings | Personal | Relationships you discover yourself, without a formal explanation. |

### Two-stage heuristic learning

Every Observation has its own workspace. Learning happens in two stages, separated by an explicit reveal gate controlled by the backend.

1. **Stage 1 — The Heuristic Hook.** Before the answer, Symposium introduces the idea through background, context, interesting observations, and questions worth investigating. The goal is to make you think first. You can form a hypothesis, question what you know, or try to explain the phenomenon yourself.
2. **Stage 2 — Solution and Understanding.** When you are ready, you reveal the second stage: the complete explanation, underlying concepts and mechanisms, reasoning, and further learning material.

The protected content is not simply hidden in the interface. The backend controls what can be returned, so Stage 2 content cannot be retrieved before you explicitly reveal it for that revision. Nothing from Stage 2 reaches the browser before that.

Personal observations and relationships stay separate from formal knowledge. An AI-generated explanation never overwrites what you originally thought.

---

## How It Works

A typical journey through Symposium looks like this.

1. **Capture.** You come across an idea, question, or phenomenon. You create an Observation for a formal topic, or a Self-Observation for your own thought.
2. **Investigate.** You open its dedicated workspace, explore the learning material, write down your reasoning, and collect information. For AI-assisted Observations, you work through the heuristic stage first and reveal the full explanation when ready.
3. **Connect.** As you explore, you may find that the idea relates to something you already studied. You create a Connection or a Self-String and give that relationship its own place.
4. **Organize.** Research can get messy. Notes, checklists, collections, attachments, and activity tracking help you manage your work.
5. **Visualize.** Instead of navigating endless lists, you explore the knowledge graph and move between related ideas.
6. **Build.** You return to earlier thoughts, add new discoveries, extend existing connections, and gradually develop a richer understanding.

One answer can lead to another question. One discovery can open an entirely different field.

---

## Knowledge Exploration

Symposium is built around a graph-based model. Concepts are nodes. Relationships are edges. Each exploration surface offers a different perspective on the same underlying knowledge, without creating separate copies of information.

| Surface | Perspective |
| --- | --- |
| Playground | Explore the knowledge graph. Move between entities and follow relationships. |
| Canvas | Arrange and navigate knowledge spatially. Understand larger structures without losing individual ideas. |
| Web | View knowledge as an interconnected network. Navigate between concepts through their relationships. |
| Focus | Concentrate on one concept and what surrounds it. |
| Cluster | Organize and explore groups of related ideas. Recognize patterns. |
| Personal Thinking Sphere | A broader vision: visualize personal observations, ideas, and relationships together to see how your thinking develops. |

---

## Research and Productivity

Discovering an idea is one thing. Investigating it, developing it, and keeping track of what you learn is another. Symposium supports the whole process.

- **Research workspaces.** Relevant entities have dedicated workspaces for research entries, reasoning, and useful information. Research revisions and publication are supported through structured backend services.
- **Notes.** Structured content, entity relationships, and mathematical notation. A place to develop research in detail.
- **Checklists.** Break big investigations into smaller tasks. Organize objectives and track progress.
- **Collections.** Group related entities together without breaking their relationships in the larger graph.
- **Attachments.** Attach supporting files to research. Backend infrastructure handles private storage, validation, controlled finalization, and cleanup.
- **Activity tracking.** Track changes and actions across your workspace as it grows.

---

## Accounts and Settings

Symposium is built around personal workspaces and user-owned information. Each account has its own workspace, with architecture designed to keep user data isolated.

- **Personal workspaces.** Your information stays yours.
- **Authentication and authorization.** Supabase Auth and PostgreSQL security policies.
- **Settings architecture.** Preferences for appearance, language, generation preferences, default modes, and notifications.
- **Administrative workspace (planned).** Authorized operational management with restricted data access and role-based authorization, not unrestricted access to private user information.

Administrative operations, user preferences, credentials, usage tracking, and quota management are treated as dedicated backend responsibilities, not just frontend settings.

---

## Technology Stack

### Frontend

| Technology | Role |
| --- | --- |
| Next.js | Application framework and routing |
| React | Interactive user interfaces |
| TypeScript | Type safety and structured contracts |
| Tailwind CSS | Styling and responsive layouts |
| shadcn/ui | Reusable interface components |
| React Flow and SVG | Interactive graph visualization |
| Zustand | Client-side state management |
| TanStack Query | Server-state management and synchronization |
| Tiptap | Rich-text editing |
| KaTeX | Mathematical notation and equations |
| IndexedDB | Local persistence in the demonstration environment |

### Backend

| Technology | Role |
| --- | --- |
| Node.js | Backend services and server-side processing |
| Supabase | Authentication, database, and storage |
| PostgreSQL | Primary persistent data store |
| SQL and PL/pgSQL | Transactions, constraints, and business operations |
| Supabase Auth | Authentication and identity management |
| Supabase Storage | Private file storage |
| Row Level Security (RLS) | User-level data access control |

### Development and testing

| Technology | Role |
| --- | --- |
| Git and GitHub | Version control and collaboration |
| Vitest | Unit and integration testing |
| Playwright | Browser-level verification |
| pgTAP | PostgreSQL testing |
| ESLint and TypeScript | Code quality |
| Docker and Supabase CLI | Local backend infrastructure |

### Built with

Next.js · React · TypeScript · Tailwind CSS · shadcn/ui · React Flow · SVG · Zustand · TanStack Query · Tiptap · KaTeX · IndexedDB · Node.js · Supabase · PostgreSQL · SQL · PL/pgSQL · Supabase Auth · Supabase Storage · Row Level Security (RLS) · Vitest · Playwright · pgTAP · ESLint · Docker · Supabase CLI · Git · GitHub

---

## Architecture

The frontend and backend stay modular and maintainable through six layers.

1. **Domain models** define the core entities and their rules.
2. **Application interfaces** describe the operations available to the application.
3. **Repository adapters** handle data persistence.
4. **Server services** implement authorized business operations.
5. **API routes** expose versioned functionality.
6. **The frontend** works with structured data contracts rather than directly accessing private database records.

This also allows the demonstration environment and the persistent backend to be developed and tested independently.

### AI and learning infrastructure

AI functionality is not an unrestricted chat bolted onto the app. The generation architecture is designed around the learning experience itself.

- Separate learning stages
- Structured generation contracts
- Validated response schemas
- Generation job and quota interfaces
- Idempotency and caching contracts
- Controlled publication
- Explicit reveal authorization

The goal is to make generated learning content predictable and compatible with how Symposium encourages people to learn.

---

## Challenges We Faced

Building Symposium raised problems that went beyond designing screens.

1. **Making learning about thinking, not just reading.** Solved with two-stage heuristic learning: separate learning content and explicit reveal authorization.
2. **Representing knowledge beyond folders and lists.** Solved with a structured graph model, dedicated entity identities, relationship memberships, transactional database operations, and graph projections.
3. **Making sure personal thoughts stay personal.** Formal and self-created entities are separated. Original user content is preserved. No compulsory AI enrichment for personal observations or relationships.
4. **Protecting the learning experience.** Protected revision access and explicit reveal authorization. The backend decides what content can be returned.
5. **Keeping frontend and backend in sync.** Shared TypeScript contracts, repository interfaces, versioned APIs, explicit database mappings, and separate verification gates.
6. **Making file handling reliable.** Controlled attachment lifecycle with preflight checks, file validation, conditional database finalization, and durable cleanup.
7. **Handling security and concurrent operations.** PostgreSQL transactions, foreign-key constraints, Row Level Security, optimistic version checks, idempotent operations, and concurrency testing.
8. **Keeping a growing knowledge network usable.** Multiple exploration surfaces and dedicated workspaces for broad exploration, focused investigation, research organization, and visual navigation.

---

## What We Are Proud Of

From an idea about changing how people learn to a structured software architecture.

- Four distinct knowledge entity types.
- Two-stage heuristic learning architecture.
- Graph-based knowledge representation.
- Dedicated research workspaces.
- Revision and source-management infrastructure.
- Persistent notes, checklists, and collections services.
- Private attachment storage and lifecycle management.
- User-scoped database security and authorization.
- Structured AI generation interfaces and contracts.
- Separate frontend and backend development pipelines.
- Extensive browser, database, integration, and concurrency verification.

### Verification checkpoint (December 21)

| # | Result | Label |
| --- | --- | --- |
| 01 | 169 | Passing frontend browser verification checks |
| 02 | 334 | Passing automated tests (1 skipped) |
| 03 | 18 | Successful database migrations |
| 04 | 575 | Passing PostgreSQL assertions |
| 05 | 15 | Passing concurrency scenarios |
| 06 | 19 | Successful database mapping checks |
| 07 | 29 | Passing gated PostgreSQL contract and recovery parity checks |
| 08 | 34 | Passing BE-05 verification checks |

Also recorded: successful production builds and successful TypeScript checks.

These numbers matter because Symposium is not just an idea or a visual prototype. There is considerable engineering behind making its core concepts reliable.

---

## Everyday Use

Imagine a student learning physics.

- **In class:** They encounter a concept and create an Observation. Instead of reading an explanation and moving on, they explore it through heuristic learning, write down their thoughts, and collect research.
- **A few days later:** They notice the same mathematical principle in audio processing. That is another discovery.
- **Then:** They create a Connection between physics, mathematics, and sound engineering. They organize related concepts into a collection, add research notes, and keep building.
- **Over time:** These are no longer isolated study notes. They are part of a growing network of understanding.

Symposium is useful for:

- **Students** connecting ideas across academic subjects.
- **Researchers** organizing investigations and hypotheses.
- **Developers** documenting technical discoveries.
- **Creators** exploring relationships between art, science, and technology.
- **Curious people** who want to preserve everyday observations.
- **Anyone** who wants something more connected than traditional notes and bookmarks.

Instead of starting from scratch each time, users build on ideas they have already collected. Symposium turns isolated discoveries into an evolving personal knowledge network.

---

## What We Learned

Building Symposium taught us that creating a meaningful AI-powered product involves more than connecting an application to a language model. We had to think carefully about how people learn, how ideas relate to one another, and how personal thinking can be preserved without being replaced by generated content.

We learned how to:

1. Design a discovery-based learning experience.
2. Represent interconnected knowledge using graph structures.
3. Separate formal information from personal reasoning.
4. Develop structured AI generation contracts.
5. Build modular frontend and backend architectures.
6. Design transactional PostgreSQL services.
7. Implement authorization and tenant isolation.
8. Handle asynchronous workflows and idempotent operations.
9. Manage secure file storage and lifecycle operations.
10. Test database concurrency and application behavior.
11. Coordinate frontend and backend development across independent milestones.

> Technology should not only make information easier to consume. It should help people become better at thinking, questioning, and understanding.

---

## What Is Next

Symposium is something we want to keep growing.

1. Completing the remaining user profile, settings, and administrative backend integration.
2. Advancing the Personal Thinking Sphere visualization.
3. Activating the persistent HTTP adapter for the frontend.
4. Completing end-to-end integration of the learning generation infrastructure.
5. Expanding evidence-grounded research and source verification.
6. Improving knowledge discovery and relationship suggestions.
7. Continuing performance, accessibility, and security improvements.

We also want to explore more advanced ways of visualizing knowledge and helping users understand how their thinking evolves over time.

---

## Team

Built for GenHacks Hackathon 2026 by:

Tanishq · Tiya · Charan · Anshuman · Ayush · Aarav · Mahit · Tina · Moksha

---

## Links

- **Live demo (playground):** https://symposium-tan.netlify.app/playground
- **Devpost submission document:** https://gofile.io/d/1oCiwwDT

---

## Closing

Symposium started with a simple question: what if learning was about more than finding answers?

We believe knowledge becomes more meaningful when we question it, investigate it, and connect it with what we already know. By bringing together heuristic learning, personal observations, interconnected knowledge graphs, research workspaces, and AI-assisted learning infrastructure, we are trying to create a space where people develop their understanding instead of simply collecting information.

Don't just learn. Question, investigate, connect, and discover.

Don't just collect knowledge. Build connections. Discover dimensions. Think beyond boundaries.

---

© 2026 Symposium team. All rights reserved.