/**
 * Synthetic Playground dataset (FE-02).
 *
 * Fourteen knowledge entities across five dimensions and thirteen
 * relationships. Every entity and relationship is fictional-but-plausible
 * demonstration content: no provider calls and no database are involved.
 * Positions are hand-authored so the initial canvas reads as a deliberate
 * map rather than random scatter.
 */
import type {
  Connection,
  GraphDataset,
  GraphLayout,
  Observation,
  SelfObservation,
  SelfString,
} from "@/domain/graph";

const CREATED_AT = "2026-12-12T09:00:00.000Z";

export const syntheticGraphLayout: GraphLayout = {
  id: "layout-synthetic-canvas",
  updatedAt: CREATED_AT,
  viewport: { x: 0, y: 0, zoom: 1 },
  positions: {
    "self-light-feels": { x: 0, y: -240 },
    "self-chord-inevitability": { x: 320, y: -240 },
    "self-fourier-practice": { x: 640, y: 440 },
    "self-arms-race-sketches": { x: 320, y: 660 },

    "obs-light": { x: 0, y: 0 },
    "obs-uncertainty-principle": { x: 640, y: 0 },
    "obs-music": { x: 320, y: 0 },
    "obs-wave-phenomena": { x: 0, y: 220 },
    "obs-fourier-analysis": { x: 320, y: 220 },
    "obs-signal-processing": { x: 640, y: 220 },
    "obs-evolution": { x: 0, y: 440 },
    "obs-game-theory": { x: 320, y: 440 },
    "obs-information-theory": { x: 960, y: 440 },
    "obs-public-key-cryptography": { x: 960, y: 660 },
  },
};

const observations: Observation[] = [
  {
    id: "obs-light",
    kind: "observation",
    origin: "ai_generated",
    title: "Light",
    dimension: "physics",
    description:
      "Electromagnetic radiation that behaves as a wave and as discrete photons. Its study links optics, colour, energy transfer and the structure of matter.",
    tags: ["optics", "electromagnetism", "waves"],
    createdAt: CREATED_AT,
  },
  {
    id: "obs-music",
    kind: "observation",
    origin: "manual",
    title: "Music",
    dimension: "arts",
    description:
      "Organised sound: pitch, rhythm and timbre arranged over time. Harmony and dissonance emerge from relationships among overlapping frequencies.",
    tags: ["sound", "harmony", "perception"],
    createdAt: CREATED_AT,
  },
  {
    id: "obs-wave-phenomena",
    kind: "observation",
    origin: "ai_generated",
    title: "Wave Phenomena",
    dimension: "physics",
    description:
      "Propagation of disturbances through a medium or field: interference, diffraction, resonance and superposition of oscillations.",
    tags: ["oscillation", "interference", "resonance"],
    createdAt: CREATED_AT,
  },
  {
    id: "obs-uncertainty-principle",
    kind: "observation",
    origin: "ai_generated",
    title: "Uncertainty Principle",
    dimension: "physics",
    description:
      "Conjugate variables such as position and momentum cannot both be known with arbitrary precision. The limit is structural, not a measurement defect.",
    tags: ["quantum", "measurement"],
    createdAt: CREATED_AT,
  },
  {
    id: "obs-fourier-analysis",
    kind: "observation",
    origin: "manual",
    title: "Fourier Analysis",
    dimension: "mathematics",
    description:
      "Decomposition of functions and signals into sums of sinusoids. It turns convolution into multiplication and makes spectra legible.",
    tags: ["spectrum", "transform", "signal"],
    createdAt: CREATED_AT,
  },
  {
    id: "obs-signal-processing",
    kind: "observation",
    origin: "manual",
    title: "Signal Processing",
    dimension: "computing",
    description:
      "Representation, filtering and transformation of audio, images and radio signals using time-domain and frequency-domain tools.",
    tags: ["filtering", "sampling", "compression"],
    createdAt: CREATED_AT,
  },
  {
    id: "obs-information-theory",
    kind: "observation",
    origin: "ai_generated",
    title: "Information Theory",
    dimension: "computing",
    description:
      "Entropy, channel capacity and coding: a mathematical account of how much information a message can carry and how reliably it survives noise.",
    tags: ["entropy", "coding", "channels"],
    createdAt: CREATED_AT,
  },
  {
    id: "obs-public-key-cryptography",
    kind: "observation",
    origin: "ai_generated",
    title: "Public-Key Cryptography",
    dimension: "computing",
    description:
      "Asymmetric encryption and signatures built on one-way functions and hard problems such as factoring and discrete logarithms.",
    tags: ["security", "one-way functions", "signatures"],
    createdAt: CREATED_AT,
  },
  {
    id: "obs-game-theory",
    kind: "observation",
    origin: "manual",
    title: "Game Theory",
    dimension: "mathematics",
    description:
      "Analysis of strategic interaction among rational agents: equilibria, incentives, cooperation and conflict under partial information.",
    tags: ["strategy", "equilibrium", "incentives"],
    createdAt: CREATED_AT,
  },
  {
    id: "obs-evolution",
    kind: "observation",
    origin: "ai_generated",
    title: "Evolution",
    dimension: "biology",
    description:
      "Change in inherited traits across generations through variation, selection, drift and gene flow. Fitness is relational to an environment.",
    tags: ["selection", "adaptation", "population"],
    createdAt: CREATED_AT,
  },
];

const selfObservations: SelfObservation[] = [
  {
    id: "self-light-feels",
    kind: "self-observation",
    origin: "self_observation",
    title: "Light feels like a wave until it doesn't",
    dimension: "physics",
    description:
      "Watching a prism split a beam, I keep picturing a wave. Then the photoelectric effect breaks the picture. Maybe the wave is a probability pattern rather than a thing.",
    tags: ["perception", "optics", "raw note"],
    createdAt: CREATED_AT,
  },
  {
    id: "self-chord-inevitability",
    kind: "self-observation",
    origin: "self_observation",
    title: "Why chord progressions feel inevitable",
    dimension: "arts",
    description:
      "A dominant chord wants to resolve. Is that cultural conditioning, shared overtones, or both braided together?",
    tags: ["music", "perception"],
    createdAt: CREATED_AT,
  },
  {
    id: "self-fourier-practice",
    kind: "self-observation",
    origin: "self_observation",
    title: "Practice log: hearing Fourier",
    dimension: "mathematics",
    description:
      "Every chord I played today felt like a stack of sine waves. Practising decomposition by ear before touching the algebra.",
    tags: ["practice", "fourier"],
    createdAt: CREATED_AT,
  },
  {
    id: "self-arms-race-sketches",
    kind: "self-observation",
    origin: "self_observation",
    title: "Sketches: evolutionary arms races",
    dimension: "biology",
    description:
      "Drew the cuckoo/host loop today. It looks like a game tree that keeps rewriting its own payoffs.",
    tags: ["evolution", "game theory", "sketch"],
    createdAt: CREATED_AT,
  },
];

const connections: Connection[] = [
  {
    id: "CN-01",
    kind: "connection",
    title: "Shared wave mathematics",
    memberIds: ["obs-light", "obs-music"],
    description:
      "Both are described by frequency, amplitude and wavelength, but light is an electromagnetic field while sound is a mechanical pressure wave. The mathematics transfers; the medium does not.",
    createdAt: CREATED_AT,
  },
  {
    id: "CN-02",
    kind: "connection",
    title: "Light as an electromagnetic wave",
    memberIds: ["obs-light", "obs-wave-phenomena"],
    description:
      "Maxwell's equations cast light as a self-propagating oscillation of electric and magnetic fields, unifying optics with wave phenomena.",
    createdAt: CREATED_AT,
  },
  {
    id: "CN-03",
    kind: "connection",
    title: "Decomposing periodic disturbance",
    memberIds: ["obs-wave-phenomena", "obs-fourier-analysis"],
    description:
      "Any well-behaved periodic signal can be rebuilt from sinusoids. Superposition and Fourier decomposition are two views of the same structure.",
    createdAt: CREATED_AT,
  },
  {
    id: "CN-04",
    kind: "connection",
    title: "From spectra to filters",
    memberIds: ["obs-fourier-analysis", "obs-signal-processing"],
    description:
      "Frequency-domain thinking is what makes filtering, compression and sampling tractable in practice.",
    createdAt: CREATED_AT,
  },
  {
    id: "CN-05",
    kind: "connection",
    title: "Timbre as a spectrum",
    memberIds: ["obs-music", "obs-fourier-analysis"],
    description:
      "Instrument timbre is a recipe of harmonics; harmony and dissonance are relations among those partials.",
    createdAt: CREATED_AT,
  },
  {
    id: "CN-06",
    kind: "connection",
    title: "Conjugate variables and bandwidth",
    memberIds: ["obs-uncertainty-principle", "obs-fourier-analysis"],
    description:
      "Time–frequency uncertainty and position–momentum uncertainty share the same Fourier structure; both trade precision in one description for precision in the conjugate one.",
    createdAt: CREATED_AT,
  },
  {
    id: "CN-07",
    kind: "connection",
    title: "Equilibria in evolutionary dynamics",
    memberIds: ["obs-evolution", "obs-game-theory"],
    description:
      "Fitness landscapes and replicator dynamics borrow the language of strategy: a stable strategy is an equilibrium of a population game.",
    createdAt: CREATED_AT,
  },
  {
    id: "CN-08",
    kind: "connection",
    title: "Secrecy as an information problem",
    memberIds: ["obs-information-theory", "obs-public-key-cryptography"],
    description:
      "One-way functions create asymmetry between computing a ciphertext and recovering the plaintext; entropy measures the uncertainty an attacker faces.",
    createdAt: CREATED_AT,
  },
];

const selfStrings: SelfString[] = [
  {
    id: "SS-01",
    kind: "self-string",
    title: "Wave or particle, depending on the question",
    memberIds: ["self-light-feels", "obs-light"],
    rationale:
      "My intuition keeps flipping because the experiment decides which description applies. That feels closer to the truth than either picture alone.",
    createdAt: CREATED_AT,
  },
  {
    id: "SS-02",
    kind: "self-string",
    title: "Resolution as learned gravity",
    memberIds: ["self-chord-inevitability", "obs-music"],
    rationale:
      "I want to test whether the pull of a dominant chord is overtone physics or years of listening habits.",
    createdAt: CREATED_AT,
  },
  {
    id: "SS-03",
    kind: "self-string",
    title: "Learning by decomposing",
    memberIds: ["self-fourier-practice", "obs-fourier-analysis"],
    rationale:
      "I understand the transform only after hearing it. This thread keeps the formal statement tied to the practice log.",
    createdAt: CREATED_AT,
  },
  {
    id: "SS-04",
    kind: "self-string",
    title: "Arms races look like games",
    memberIds: ["self-arms-race-sketches", "obs-game-theory"],
    rationale:
      "The sketch is not rigorous, but the shape of the loop matches a repeated game with shifting payoffs.",
    createdAt: CREATED_AT,
  },
  {
    id: "SS-05",
    kind: "self-string",
    title: "Prism and chord",
    memberIds: ["self-light-feels", "self-chord-inevitability"],
    rationale:
      "Both are moments where a hidden structure suddenly became visible or audible to me.",
    createdAt: CREATED_AT,
  },
];

export const syntheticGraphDataset: GraphDataset = {
  observations,
  selfObservations,
  connections,
  selfStrings,
  layout: syntheticGraphLayout,
};


