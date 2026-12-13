/**
 * Deterministic FE-02-compatible demo fixtures, now UUID-keyed and safe-DTO
 * ready. This module is only imported by the mock seed adapter and tests.
 */
import type { ISODate, UUID } from "@/domain/contracts";
import { richDocFromPlainText } from "@/domain/content";
import type { RichBlock, RichBlocks } from "@/domain/content";
import type { Stage1, Stage2 } from "@/domain/research";

import {
  demoIds,
  demoWorkspacePositions,
} from "@/adapters/mock/fixtures/demo-ids";
import { DEMO_FIXTURE_VERSION } from "@/adapters/mock/indexeddb/schema";
import type {
  ConnectionMemberRecord,
  ConnectionRecord,
  LayoutPositionRecord,
  LayoutRecord,
  MetaRecord,
  ObservationRecord,
  ResearchEntryRecord,
  RevealRecord,
  RevisionRecord,
  SourceLinkRecord,
  SourceRecord,
  WorkspaceRecord,
} from "@/adapters/mock/indexeddb/schema";

export const DEMO_CREATED_AT = "2026-12-12T09:00:00.000Z" satisfies ISODate;
export const STAGE2_CANARY = "STAGE2_CANARY_DO_NOT_LEAK";

const T = DEMO_CREATED_AT;
const WORKSPACE = demoIds.workspaceA;
const USER = demoIds.userA;

function formalObservation(
  id: UUID,
  title: string,
  safeSummary: string,
  dimension: string,
  tags: string[],
  origin: "manual" | "ai_generated",
  activeRevisionId: UUID | null = null,
): ObservationRecord {
  return {
    id,
    workspaceId: WORKSPACE,
    createdBy: USER,
    kind: "observation",
    origin,
    title,
    safeSummary,
    dimension,
    tags,
    status: "ready",
    activeRevisionId,
    version: 1,
    createdAt: T,
    updatedAt: T,
  };
}

const observations: ObservationRecord[] = [
  formalObservation(
    demoIds.observations.light,
    "Light",
    "Electromagnetic radiation that behaves as a wave and as discrete photons. Its study links optics, colour, energy transfer and the structure of matter.",
    "physics",
    ["optics", "electromagnetism", "waves"],
    "ai_generated",
    demoIds.revisionLight,
  ),
  formalObservation(
    demoIds.observations.music,
    "Music",
    "Organised sound: pitch, rhythm and timbre arranged over time. Harmony and dissonance emerge from relationships among overlapping frequencies.",
    "arts",
    ["sound", "harmony", "perception"],
    "manual",
  ),
  formalObservation(
    demoIds.observations.wavePhenomena,
    "Wave Phenomena",
    "Propagation of disturbances through a medium or field: interference, diffraction, resonance and superposition of oscillations.",
    "physics",
    ["oscillation", "interference", "resonance"],
    "ai_generated",
  ),
  formalObservation(
    demoIds.observations.uncertainty,
    "Uncertainty Principle",
    "Conjugate variables such as position and momentum cannot both be known with arbitrary precision. The limit is structural, not a measurement defect.",
    "physics",
    ["quantum", "measurement"],
    "ai_generated",
  ),
  formalObservation(
    demoIds.observations.fourier,
    "Fourier Analysis",
    "Decomposition of functions and signals into sums of sinusoids. It turns convolution into multiplication and makes spectra legible.",
    "mathematics",
    ["spectrum", "transform", "signal"],
    "manual",
    demoIds.revisionFourier,
  ),
  formalObservation(
    demoIds.observations.signalProcessing,
    "Signal Processing",
    "Representation, filtering and transformation of audio, images and radio signals using time-domain and frequency-domain tools.",
    "computing",
    ["filtering", "sampling", "compression"],
    "manual",
  ),
  formalObservation(
    demoIds.observations.informationTheory,
    "Information Theory",
    "Entropy, channel capacity and coding: a mathematical account of how much information a message can carry and how reliably it survives noise.",
    "computing",
    ["entropy", "coding", "channels"],
    "ai_generated",
  ),
  formalObservation(
    demoIds.observations.publicKeyCryptography,
    "Public-Key Cryptography",
    "Asymmetric encryption and signatures built on one-way functions and hard problems such as factoring and discrete logarithms.",
    "computing",
    ["security", "one-way functions", "signatures"],
    "ai_generated",
  ),
  formalObservation(
    demoIds.observations.gameTheory,
    "Game Theory",
    "Analysis of strategic interaction among rational agents: equilibria, incentives, cooperation and conflict under partial information.",
    "mathematics",
    ["strategy", "equilibrium", "incentives"],
    "manual",
  ),
  formalObservation(
    demoIds.observations.evolution,
    "Evolution",
    "Change in inherited traits across generations through variation, selection, drift and gene flow. Fitness is relational to an environment.",
    "biology",
    ["selection", "adaptation", "population"],
    "ai_generated",
  ),
];

function selfObservation(
  id: UUID,
  title: string,
  safeSummary: string,
  dimension: string,
  tags: string[],
): ObservationRecord {
  return {
    id,
    workspaceId: WORKSPACE,
    createdBy: USER,
    kind: "self-observation",
    origin: "self_observation",
    title,
    safeSummary,
    dimension,
    tags,
    status: "draft",
    activeRevisionId: null,
    rawContext: richDocFromPlainText(safeSummary),
    version: 1,
    createdAt: T,
    updatedAt: T,
  };
}

observations.push(
  selfObservation(
    demoIds.observations.selfLight,
    "Light feels like a wave until it doesn't",
    "Watching a prism split a beam, I keep picturing a wave. Then the photoelectric effect breaks the picture. Maybe the wave is a probability pattern rather than a thing.",
    "physics",
    ["perception", "optics", "raw note"],
  ),
  selfObservation(
    demoIds.observations.selfChord,
    "Why chord progressions feel inevitable",
    "A dominant chord wants to resolve. Is that cultural conditioning, shared overtones, or both braided together?",
    "arts",
    ["music", "perception"],
  ),
  selfObservation(
    demoIds.observations.selfFourierPractice,
    "Practice log: hearing Fourier",
    "Every chord I played today felt like a stack of sine waves. Practising decomposition by ear before touching the algebra.",
    "mathematics",
    ["practice", "fourier"],
  ),
  selfObservation(
    demoIds.observations.selfArmsRace,
    "Sketches: evolutionary arms races",
    "Drew the cuckoo/host loop today. It looks like a game tree that keeps rewriting its own payoffs.",
    "biology",
    ["evolution", "game theory", "sketch"],
  ),
);

function structuredConnection(
  id: UUID,
  title: string,
  safeSummary: string,
  memberIds: [UUID, UUID],
): ConnectionRecord {
  return {
    id,
    workspaceId: WORKSPACE,
    createdBy: USER,
    kind: "connection",
    title,
    safeSummary,
    memberIds,
    status: "ready",
    activeRevisionId: null,
    version: 1,
    createdAt: T,
    updatedAt: T,
  };
}

function personalString(
  id: UUID,
  title: string,
  safeSummary: string,
  rationale: string,
  memberIds: [UUID, UUID],
): ConnectionRecord {
  return {
    id,
    workspaceId: WORKSPACE,
    createdBy: USER,
    kind: "self-string",
    title,
    safeSummary,
    rationale,
    style: { tone: "normal", weight: 1, dash: "dashed" },
    memberIds,
    status: "ready",
    activeRevisionId: null,
    version: 1,
    createdAt: T,
    updatedAt: T,
  };
}

const connections: ConnectionRecord[] = [
  structuredConnection(
    demoIds.relationships.lightMusic,
    "Shared wave mathematics",
    "Both are described by frequency, amplitude and wavelength, but light is an electromagnetic field while sound is a mechanical pressure wave. The mathematics transfers; the medium does not.",
    [demoIds.observations.light, demoIds.observations.music],
  ),
  structuredConnection(
    demoIds.relationships.lightWave,
    "Light as an electromagnetic wave",
    "Maxwell's equations cast light as a self-propagating oscillation of electric and magnetic fields, unifying optics with wave phenomena.",
    [demoIds.observations.light, demoIds.observations.wavePhenomena],
  ),
  structuredConnection(
    demoIds.relationships.waveFourier,
    "Decomposing periodic disturbance",
    "Any well-behaved periodic signal can be rebuilt from sinusoids. Superposition and Fourier decomposition are two views of the same structure.",
    [demoIds.observations.wavePhenomena, demoIds.observations.fourier],
  ),
  structuredConnection(
    demoIds.relationships.fourierSignal,
    "From spectra to filters",
    "Frequency-domain thinking is what makes filtering, compression and sampling tractable in practice.",
    [demoIds.observations.fourier, demoIds.observations.signalProcessing],
  ),
  structuredConnection(
    demoIds.relationships.musicFourier,
    "Timbre as a spectrum",
    "Instrument timbre is a recipe of harmonics; harmony and dissonance are relations among those partials.",
    [demoIds.observations.music, demoIds.observations.fourier],
  ),
  structuredConnection(
    demoIds.relationships.uncertaintyFourier,
    "Conjugate variables and bandwidth",
    "Time-frequency uncertainty and position-momentum uncertainty share the same Fourier structure.",
    [demoIds.observations.uncertainty, demoIds.observations.fourier],
  ),
  structuredConnection(
    demoIds.relationships.evolutionGame,
    "Equilibria in evolutionary dynamics",
    "Fitness landscapes and replicator dynamics borrow the language of strategy: a stable strategy is an equilibrium of a population game.",
    [demoIds.observations.evolution, demoIds.observations.gameTheory],
  ),
  structuredConnection(
    demoIds.relationships.infoCryptography,
    "Secrecy as an information problem",
    "One-way functions create asymmetry between computing a ciphertext and recovering the plaintext; entropy measures the attacker's uncertainty.",
    [
      demoIds.observations.informationTheory,
      demoIds.observations.publicKeyCryptography,
    ],
  ),
  personalString(
    demoIds.relationships.selfLightToLight,
    "Wave or particle, depending on the question",
    "My intuition keeps flipping because the experiment decides which description applies.",
    "My intuition keeps flipping because the experiment decides which description applies. That feels closer to the truth than either picture alone.",
    [demoIds.observations.selfLight, demoIds.observations.light],
  ),
  personalString(
    demoIds.relationships.selfChordToMusic,
    "Resolution as learned gravity",
    "I want to test whether the pull of a dominant chord is overtone physics or listening habits.",
    "I want to test whether the pull of a dominant chord is overtone physics or years of listening habits.",
    [demoIds.observations.selfChord, demoIds.observations.music],
  ),
  personalString(
    demoIds.relationships.selfPracticeToFourier,
    "Learning by decomposing",
    "I understand the transform only after hearing it; this thread ties the formal statement to the practice log.",
    "I understand the transform only after hearing it. This thread keeps the formal statement tied to the practice log.",
    [demoIds.observations.selfFourierPractice, demoIds.observations.fourier],
  ),
  personalString(
    demoIds.relationships.selfArmsToGame,
    "Arms races look like games",
    "The sketch is not rigorous, but the loop matches a repeated game with shifting payoffs.",
    "The sketch is not rigorous, but the shape of the loop matches a repeated game with shifting payoffs.",
    [demoIds.observations.selfArmsRace, demoIds.observations.gameTheory],
  ),
  personalString(
    demoIds.relationships.selfLightToChord,
    "Prism and chord",
    "Both are moments where a hidden structure suddenly became visible or audible to me.",
    "Both are moments where a hidden structure suddenly became visible or audible to me.",
    [demoIds.observations.selfLight, demoIds.observations.selfChord],
  ),
];

const members: ConnectionMemberRecord[] = connections.flatMap((connection) =>
  connection.memberIds.map((observationId, ordinal) => ({
    key: `${connection.id}:${observationId}`,
    workspaceId: WORKSPACE,
    connectionId: connection.id,
    observationId,
    ordinal,
  })),
);

const workspaceA: WorkspaceRecord = {
  id: demoIds.workspaceA,
  ownerId: demoIds.userA,
  name: "Avery's private workspace",
  createdAt: T,
};

const workspaceB: WorkspaceRecord = {
  id: demoIds.workspaceB,
  ownerId: demoIds.userB,
  name: "Rowan's private workspace",
  createdAt: T,
};

const layoutA: LayoutRecord = {
  id: demoIds.layoutA,
  workspaceId: WORKSPACE,
  userId: USER,
  viewKey: "canvas",
  viewport: { x: 0, y: 0, zoom: 1 },
  version: 1,
  updatedAt: T,
};

const layoutPositions: LayoutPositionRecord[] = Object.entries(
  demoWorkspacePositions,
).map(([observationId, position]) => ({
  key: `${demoIds.layoutA}:${observationId}`,
  workspaceId: WORKSPACE,
  layoutId: demoIds.layoutA,
  observationId,
  x: position.x,
  y: position.y,
  pinned: false,
}));

/* ---------------------------------------------------------------------------
   Research fixtures
   ------------------------------------------------------------------------- */

function paragraph(text: string): RichBlock {
  return { type: "paragraph", inlines: [{ type: "text", text }] };
}

function mathBlock(latex: string): RichBlock {
  return { type: "math_block", latex };
}

function blocksOf(...items: RichBlock[]): RichBlocks {
  return { schemaVersion: 1, blocks: items };
}

function stage1For(topic: string, sourceIds: UUID[]): Stage1 {
  return {
    schemaVersion: 1,
    originators: [],
    historicalPeriod: null,
    originalContext: blocksOf(
      paragraph(`${topic} is presented here as a synthetic demo investigation.`),
    ),
    significance: blocksOf(
      paragraph(
        "The historical problem and its significance are summarised without revealing the solution.",
      ),
    ),
    bottleneck: blocksOf(
      paragraph(
        "Investigate which assumptions limited the original approach before revealing Stage 2.",
      ),
    ),
    problemStatement: blocksOf(
      paragraph("Form a hypothesis and record the questions you want to test."),
    ),
    investigationQuestions: [
      blocksOf(paragraph("What structure is shared, and where does the analogy fail?")),
    ],
    sourceIds,
  };
}

function stage2For(
  topic: string,
  sourceIds: UUID[],
  options: { canary?: string; latex?: string } = {},
): Stage2 {
  return {
    schemaVersion: 1,
    coreSolution: blocksOf(
      paragraph(
        options.canary
          ? `${options.canary}: the revealed solution describes how ${topic} is explained by the underlying mechanism.`
          : `The revealed solution explains how ${topic} follows from the underlying mechanism.`,
      ),
    ),
    mechanism: blocksOf(
      options.latex
        ? mathBlock(options.latex)
        : paragraph("The mechanism is argued from the supplied evidence."),
    ),
    timeline: [],
    originalBreakthrough: null,
    intermediateWorkarounds: [],
    modernDevelopments: [],
    limitations: [blocksOf(paragraph("Synthetic demo content; not a verified reference."))],
    crossDimensionalFraming: [],
    claims: [
      {
        text: blocksOf(paragraph("The mechanism is illustrated with a bounded example.")),
        sourceIds,
        evidenceType: "hypothesis",
        verification: "uncertain",
      },
    ],
    sourceIds,
  };
}

const sources: SourceRecord[] = [
  {
    id: demoIds.sources.wavePrimer,
    workspaceId: WORKSPACE,
    createdBy: USER,
    title: "Waves: a synthetic primer",
    url: "https://example.org/synthetic/waves",
    authors: ["Demo Fixture"],
    publisher: "Symposium Demo",
    publishedAt: T,
    retrievedAt: T,
    sourceType: "web",
    snippet: "A safe pre-reveal summary of oscillating systems.",
  },
  {
    id: demoIds.sources.fourerHistory,
    workspaceId: WORKSPACE,
    createdBy: USER,
    title: "Fourier and the analysis of heat",
    url: "https://example.org/synthetic/fourier-history",
    authors: ["Demo Fixture"],
    publisher: "Symposium Demo",
    publishedAt: T,
    retrievedAt: T,
    sourceType: "web",
    snippet: "Historical context that does not reveal the solution.",
  },
  {
    id: demoIds.sources.fourierRevealed,
    workspaceId: WORKSPACE,
    createdBy: USER,
    title: "Post-reveal source: spectral decomposition",
    url: "https://example.org/synthetic/fourier-revealed",
    authors: ["Demo Fixture"],
    publisher: "Symposium Demo",
    publishedAt: T,
    retrievedAt: T,
    sourceType: "web",
    snippet: "Visible only after an explicit reveal.",
  },
  {
    id: demoIds.sources.lightRevealed,
    workspaceId: WORKSPACE,
    createdBy: USER,
    title: "POST_REVEAL_SOURCE_CANARY: hidden spectral appendix",
    url: "https://example.org/synthetic/light-revealed",
    authors: ["Demo Fixture"],
    publisher: "Symposium Demo",
    publishedAt: T,
    retrievedAt: T,
    sourceType: "web",
    snippet: "This source must not appear in a locked response.",
  },
];

const revisions: RevisionRecord[] = [
  {
    id: demoIds.revisionLight,
    workspaceId: WORKSPACE,
    entityType: "observation",
    entityId: demoIds.observations.light,
    revisionNo: 1,
    stage1: stage1For("Light", [demoIds.sources.wavePrimer]),
    stage2: stage2For("Light", [demoIds.sources.wavePrimer, demoIds.sources.lightRevealed], {
      canary: STAGE2_CANARY,
      latex: "c = \\lambda f",
    }),
    schemaVersion: 1,
    provenance: { source: "synthetic-demo", promptVersion: "demo-1" },
    createdBy: USER,
    createdAt: T,
  },
  {
    id: demoIds.revisionFourier,
    workspaceId: WORKSPACE,
    entityType: "observation",
    entityId: demoIds.observations.fourier,
    revisionNo: 1,
    stage1: stage1For("Fourier Analysis", [demoIds.sources.fourerHistory]),
    stage2: stage2For(
      "Fourier Analysis",
      [demoIds.sources.fourerHistory, demoIds.sources.fourierRevealed],
      {
        latex: "F(\\omega)=\\int_{-\\infty}^{\\infty} f(t)e^{-i\\omega t}\\,dt",
      },
    ),
    schemaVersion: 1,
    provenance: { source: "synthetic-demo", promptVersion: "demo-1" },
    createdBy: USER,
    createdAt: T,
  },
];

const reveals: RevealRecord[] = [
  {
    key: `${WORKSPACE}:${USER}:observation:${demoIds.observations.fourier}:${demoIds.revisionFourier}`,
    workspaceId: WORKSPACE,
    userId: USER,
    entityType: "observation",
    entityId: demoIds.observations.fourier,
    revisionId: demoIds.revisionFourier,
    revealedAt: T,
  },
];

const sourceLinks: SourceLinkRecord[] = [
  {
    key: `${demoIds.sources.wavePrimer}:observation:${demoIds.observations.light}:${demoIds.revisionLight}`,
    workspaceId: WORKSPACE,
    sourceId: demoIds.sources.wavePrimer,
    entityType: "observation",
    entityId: demoIds.observations.light,
    revisionId: demoIds.revisionLight,
    citationKey: "waves",
    visibility: "pre_reveal",
  },
  {
    key: `${demoIds.sources.lightRevealed}:observation:${demoIds.observations.light}:${demoIds.revisionLight}`,
    workspaceId: WORKSPACE,
    sourceId: demoIds.sources.lightRevealed,
    entityType: "observation",
    entityId: demoIds.observations.light,
    revisionId: demoIds.revisionLight,
    citationKey: "spectral",
    visibility: "post_reveal",
  },
  {
    key: `${demoIds.sources.fourerHistory}:observation:${demoIds.observations.fourier}:${demoIds.revisionFourier}`,
    workspaceId: WORKSPACE,
    sourceId: demoIds.sources.fourerHistory,
    entityType: "observation",
    entityId: demoIds.observations.fourier,
    revisionId: demoIds.revisionFourier,
    citationKey: "heat",
    visibility: "pre_reveal",
  },
  {
    key: `${demoIds.sources.fourierRevealed}:observation:${demoIds.observations.fourier}:${demoIds.revisionFourier}`,
    workspaceId: WORKSPACE,
    sourceId: demoIds.sources.fourierRevealed,
    entityType: "observation",
    entityId: demoIds.observations.fourier,
    revisionId: demoIds.revisionFourier,
    citationKey: "spectrum",
    visibility: "post_reveal",
  },
];

const researchEntries: ResearchEntryRecord[] = [
  {
    id: demoIds.research.lightHypothesis,
    workspaceId: WORKSPACE,
    createdBy: USER,
    entityType: "observation",
    entityId: demoIds.observations.light,
    entityRef: { type: "observation", id: demoIds.observations.light },
    type: "hypothesis",
    title: "Hypothesis: light as a probability pattern",
    content: {
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Perhaps the wave description is a probability amplitude rather than a physical medium.",
              },
            ],
          },
          {
            type: "blockMath",
            attrs: { latex: "E = h f" },
          },
        ],
      },
    },
    version: 1,
    createdAt: T,
    updatedAt: T,
  },
];

const meta: MetaRecord = {
  key: "fixture",
  value: {
    fixtureVersion: DEMO_FIXTURE_VERSION,
    seededAt: T,
    workspaceIds: [demoIds.workspaceA, demoIds.workspaceB],
  },
};

export interface DemoSeedData {
  readonly workspaces: readonly WorkspaceRecord[];
  readonly observations: readonly ObservationRecord[];
  readonly connections: readonly ConnectionRecord[];
  readonly members: readonly ConnectionMemberRecord[];
  readonly layouts: readonly LayoutRecord[];
  readonly layoutPositions: readonly LayoutPositionRecord[];
  readonly revisions: readonly RevisionRecord[];
  readonly reveals: readonly RevealRecord[];
  readonly sources: readonly SourceRecord[];
  readonly sourceLinks: readonly SourceLinkRecord[];
  readonly researchEntries: readonly ResearchEntryRecord[];
  readonly meta: MetaRecord;
}

/** Builds a fresh copy so tests cannot mutate the module-level fixtures. */
export function createDemoSeed(): DemoSeedData {
  return {
    workspaces: [workspaceA, workspaceB],
    observations: [...observations],
    connections: [...connections],
    members: [...members],
    layouts: [layoutA],
    layoutPositions: [...layoutPositions],
    revisions: [...revisions],
    reveals: [...reveals],
    sources: [...sources],
    sourceLinks: [...sourceLinks],
    researchEntries: [...researchEntries],
    meta,
  };
}

export const demoSeed = createDemoSeed();
