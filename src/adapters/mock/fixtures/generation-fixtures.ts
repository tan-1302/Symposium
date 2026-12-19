/**
 * Deterministic FE-06 simulated research fixtures.
 *
 * These fixtures are synthetic demonstration content. They never claim to be
 * genuine AI output, never contain real citations or invented historical
 * figures/dates, and are clearly labelled as simulated in the UI. Unsupported
 * topics/relationships return `null` so the generator reports an accurate
 * `fixture_unavailable` demo state rather than fabricating research.
 */
import type { EntityRef, UUID } from "@/domain/contracts";
import { parseContract, SymposiumError } from "@/domain/contracts";
import type { RichBlock, RichBlocks, RichInline } from "@/domain/content";
import {
  stage1Schema,
  stage2Schema,
  type SourceDTO,
  type Stage1,
  type Stage2,
} from "@/domain/research";
import { sourceDtoSchema } from "@/domain/research";

export type SimulatedFixtureSource = Pick<
  SourceDTO,
  | "id"
  | "title"
  | "url"
  | "authors"
  | "publisher"
  | "publishedAt"
  | "retrievedAt"
  | "sourceType"
  | "snippet"
  | "visibility"
  | "citationKey"
>;

export interface SimulatedResearchFixture {
  readonly fixtureKey: string;
  readonly entityType: EntityRef["type"];
  readonly displayTitle: string;
  readonly stage1: Stage1;
  readonly stage2: Stage2;
  readonly sources: readonly SimulatedFixtureSource[];
  readonly provenance: Readonly<Record<string, string>>;
}

const SYNTHETIC_DATE = "2026-12-19T09:00:00.000Z";

function text(value: string): RichInline {
  return { type: "text", text: value };
}

function paragraph(value: string): RichBlocks {
  return {
    schemaVersion: 1,
    blocks: [{ type: "paragraph", inlines: [text(value)] }],
  };
}

function blocks(...items: Array<RichBlock | RichBlocks>): RichBlocks {
  const flattened: RichBlock[] = [];
  for (const item of items) {
    if ("type" in item) {
      flattened.push(item);
    } else {
      flattened.push(...item.blocks);
    }
  }
  return { schemaVersion: 1, blocks: flattened };
}

function list(items: readonly string[], ordered = false): RichBlock {
  return {
    type: "list",
    ordered,
    items: items.map((item) => [text(item)]),
  };
}

function definition(term: string, explanation: string): RichBlock {
  return {
    type: "definition",
    term,
    explanation: [text(explanation)],
  };
}

function mathBlock(latex: string): RichBlock {
  return { type: "math_block", latex };
}

function heading(value: string, level: 2 | 3 = 3): RichBlock {
  return { type: "heading", level, text: value };
}

function normalizeTitle(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function sourceUuid(group: number, slot: number): UUID {
  const tail = `${slot}`.padStart(12, "0");
  return `${group}-0000-4000-8000-${tail}`;
}

function sourceRecord(
  id: UUID,
  title: string,
  slug: string,
  citationKey: string,
  visibility: "pre_reveal" | "post_reveal",
  snippet: string,
): SimulatedFixtureSource {
  return {
    id,
    title,
    url: `https://example.org/symposium-demo/${slug}/${citationKey}`,
    authors: ["Symposium Demo"],
    publisher: "Symposium Demo (synthetic)",
    publishedAt: null,
    retrievedAt: SYNTHETIC_DATE,
    sourceType: "web",
    snippet,
    visibility,
    citationKey,
  };
}

function observationSourceIds(index: number): { pre: UUID; post: UUID } {
  return {
    pre: sourceUuid(61000000, index * 10 + 1),
    post: sourceUuid(61000000, index * 10 + 2),
  };
}

function connectionSourceIds(index: number): { pre: UUID; post: UUID } {
  return {
    pre: sourceUuid(62000000, index * 10 + 1),
    post: sourceUuid(62000000, index * 10 + 2),
  };
}

interface ObservationProfile {
  readonly key: string;
  readonly title: string;
  readonly slug: string;
  readonly context: string;
  readonly problem: string;
  readonly significance: string;
  readonly bottleneck: string;
  readonly concepts: readonly string[];
  readonly questions: readonly string[];
  readonly solution: string;
  readonly mechanism: string;
  readonly latex: string;
  readonly development: string;
  readonly modern: string;
  readonly limitation: string;
  readonly implication: string;
}

const observationProfiles: readonly ObservationProfile[] = [
  {
    key: "light",
    title: "Light",
    slug: "light",
    context:
      "A simulated investigation framing for Light. It presents the tension between ray-like propagation, wave-like interference and discrete energy exchange without attributing dated historical claims or real citations.",
    problem:
      "How can one coherent account describe light as a propagating phenomenon while also explaining discrete interactions with matter and interference patterns?",
    significance:
      "Resolving the description of light is a prototype for reconciling seemingly incompatible models of the same physical phenomenon.",
    bottleneck:
      "A purely continuous wave picture and a purely discrete particle picture each explain part of the evidence while leaving the other part unexplained.",
    concepts: [
      "Propagation and rays",
      "Interference and superposition",
      "Discrete energy exchange",
      "Measurement context",
    ],
    questions: [
      "Which observations force a wave description, and which force a discrete description?",
      "What mathematical object could carry both continuous propagation and discrete energy?",
      "How would you test whether the two descriptions are approximations of a deeper structure?",
    ],
    solution:
      "In this simulated dossier, the established resolution combines a wave-like field description for propagation with quantized energy exchange for interaction, treated as complementary aspects of a single quantum description.",
    mechanism:
      "The simulated explanation models propagation with a phase-bearing field and interactions with discrete quanta whose energy scales with frequency. The illustrative relation below is demonstration mathematics, not a verified derivation.",
    latex: "E = h f",
    development:
      "Simulated note: historical workarounds are intentionally omitted because this demo does not invent dated historical records.",
    modern:
      "Modern treatments extend the same tension into quantum field theory, where propagation and detection are described within one formalism while remaining operationally distinct.",
    limitation:
      "The wave/particle vocabulary is a model-dependent summary and can mislead if treated as a literal picture of microscopic objects.",
    implication:
      "The same pattern of reconciling complementary descriptions recurs in signal analysis, chemistry and computing models.",
  },
  {
    key: "music",
    title: "Music",
    slug: "music",
    context:
      "A simulated investigation framing for Music as structured sound. It focuses on how acoustic relationships become perceived patterns without inventing historical attributions.",
    problem:
      "Why do certain combinations of sounds produce stable perceived structure while others sound tense or unstable?",
    significance:
      "Music links physical vibration, mathematical proportion and human perception, making it a bridge between dimensions.",
    bottleneck:
      "Describing sound as raw frequency content does not by itself explain why listeners group sounds into stable relationships and expectations.",
    concepts: [
      "Frequency and pitch",
      "Harmonic ratios",
      "Consonance and dissonance",
      "Perceptual grouping",
    ],
    questions: [
      "What simple ratios appear when two tones sound stable together?",
      "How does the ear combine simultaneous frequencies into perceived pitch or timbre?",
      "Which parts of musical structure are physical constraints and which are cultural conventions?",
    ],
    solution:
      "The simulated resolution treats musical stability as arising from overlapping harmonic structure, combined with learned perceptual expectations rather than a single acoustic rule.",
    mechanism:
      "A simulated harmonic model compares frequency ratios and overlapping partials. The proportion shown is a demonstration relation between harmonic series terms, not a universal rule for all music.",
    latex: "\\frac{f_2}{f_1} = \\frac{n_2}{n_1}",
    development:
      "Simulated note: this dossier avoids dated historical claims and real citations; it demonstrates only a structural investigation framing.",
    modern:
      "Contemporary analysis combines acoustics, psychoacoustics, tuning theory and cultural context to explain musical structure.",
    limitation:
      "Simple integer ratios are neither necessary nor sufficient for perceived consonance across instruments, timbres and musical cultures.",
    implication:
      "Studying music shows how physical signals, mathematical structure and embodied perception can constrain one another.",
  },
  {
    key: "wave phenomena",
    title: "Wave Phenomena",
    slug: "wave-phenomena",
    context:
      "A simulated investigation framing for Wave Phenomena covering superposition, interference and propagation as a shared pattern across dimensions.",
    problem:
      "What common mathematical structure explains why disturbances can add, cancel, diffract and transport energy across very different systems?",
    significance:
      "Wave reasoning unifies optics, acoustics, mechanics and signal transmission while remaining abstract enough to transfer across dimensions.",
    bottleneck:
      "The same observed patterns arise from apparently unrelated physical systems, making it unclear which properties are essential and which are incidental.",
    concepts: [
      "Superposition",
      "Phase and amplitude",
      "Interference",
      "Boundary conditions",
    ],
    questions: [
      "Which properties must a system have for superposition to hold?",
      "How do relative phases determine whether two disturbances reinforce or cancel?",
      "What changes when a wave meets a boundary or a changing medium?",
    ],
    solution:
      "The simulated resolution describes waves as solutions whose linear combinations encode interference, with boundary conditions selecting allowed patterns.",
    mechanism:
      "The demonstration uses a one-dimensional sinusoidal profile and phase addition to show how amplitude depends on relative phase.",
    latex: "A(x,t) = A_0 \\sin(k x - \\omega t + \\phi)",
    development:
      "Simulated note: historical development is omitted here because no dated records are asserted by this demonstration fixture.",
    modern:
      "Modern treatments generalize wave behavior to dispersive media, nonlinear systems and coupled oscillators.",
    limitation:
      "Not every oscillating or transport phenomenon is linear; superposition is an approximation or a special case.",
    implication:
      "Wave structure provides a transferable lens for crossing between physical, musical and informational dimensions.",
  },
  {
    key: "fourier analysis",
    title: "Fourier Analysis",
    slug: "fourier-analysis",
    context:
      "A simulated investigation framing for Fourier Analysis as the decomposition of structured signals into frequency components.",
    problem:
      "How can a complicated signal be reconstructed from, or understood through, simpler periodic components?",
    significance:
      "Frequency decomposition connects differential equations, data compression, acoustics and imaging.",
    bottleneck:
      "Many natural signals are not periodic and may not be smooth, so an elementary periodic-sum intuition does not immediately generalize.",
    concepts: [
      "Orthogonality",
      "Frequency decomposition",
      "Integral transforms",
      "Convergence",
    ],
    questions: [
      "What inner-product property makes sine and cosine components independent?",
      "How must the periodic idea be adapted for a finite or non-periodic signal?",
      "Which conditions determine whether a decomposition converges back to the original signal?",
    ],
    solution:
      "The simulated resolution represents a signal as a superposition of orthogonal components, extending periodic series to integral transforms for non-periodic functions.",
    mechanism:
      "The illustrative formula states the synthesis relation for a periodic signal; the demonstration does not attempt a full convergence proof.",
    latex: "f(t) = \\sum_{n=-\\infty}^{\\infty} c_n e^{i n \\omega_0 t}",
    development:
      "Simulated note: no real historical timeline is asserted; the fixture focuses on the mathematical investigation structure.",
    modern:
      "Discrete and fast transforms make frequency analysis practical for digital audio, images, communications and numerical simulation.",
    limitation:
      "A global frequency decomposition can obscure local timing information; time-frequency methods are needed when both matter.",
    implication:
      "Fourier reasoning shows how changing representation can turn a hard problem into a simpler one.",
  },
  {
    key: "signal processing",
    title: "Signal Processing",
    slug: "signal-processing",
    context:
      "A simulated investigation framing for Signal Processing: extracting reliable structure from noisy measurements.",
    problem:
      "How can information be separated from noise and distortion when measurements are finite, sampled and imperfect?",
    significance:
      "Signal processing underlies communications, audio, imaging, control and scientific instrumentation.",
    bottleneck:
      "Filtering noise without destroying meaningful structure requires a model of both the signal and the disturbance.",
    concepts: [
      "Sampling",
      "Filtering",
      "Noise models",
      "Time and frequency domains",
    ],
    questions: [
      "What is the minimum sampling rate needed to preserve a band-limited signal?",
      "What trade-offs appear when a filter is made sharper?",
      "How does the choice of noise model change the best recovery method?",
    ],
    solution:
      "The simulated resolution combines sampling theory, transform-domain filtering and statistical estimation, chosen according to assumptions about signal and noise.",
    mechanism:
      "The demonstration states the sampling relation as an illustrative constraint linking sample rate and bandwidth.",
    latex: "f_s > 2 B",
    development:
      "Simulated note: this fixture does not assert dated historical events; it presents a structural investigation frame.",
    modern:
      "Modern pipelines integrate adaptive filtering, sparse representations and machine learning while still relying on sampling and noise assumptions.",
    limitation:
      "No filter or estimator can recover structure that was never represented in the measurements; assumptions matter as much as algorithms.",
    implication:
      "Signal-processing questions recur wherever noisy evidence must support reliable inference.",
  },
  {
    key: "uncertainty principle",
    title: "Uncertainty Principle",
    slug: "uncertainty-principle",
    context:
      "A simulated investigation framing for the Uncertainty Principle as a structural relationship between paired descriptions.",
    problem:
      "Why do certain paired quantities trade off in precision, and when is that trade-off a limitation of measurement versus a property of the description?",
    significance:
      "The principle clarifies how mathematical structure constrains what can be simultaneously sharp in a physical theory.",
    bottleneck:
      "Everyday language encourages treating uncertainty as ignorance, obscuring the distinction between measurement disturbance and intrinsic spread.",
    concepts: [
      "Conjugate variables",
      "Wave packets",
      "Fourier reciprocity",
      "Statistical spread",
    ],
    questions: [
      "How is the width of a wave packet related to the spread of its frequency components?",
      "Which pairs of quantities cannot both be arbitrarily sharp in the same description?",
      "How would you distinguish a preparation limitation from a detection limitation?",
    ],
    solution:
      "The simulated resolution derives a lower bound on the product of spreads from the properties of Fourier-conjugate representations.",
    mechanism:
      "The illustrative inequality indicates the form of the trade-off; the demonstration presents it as a structural relation, not a full derivation.",
    latex: "\\Delta x \\, \\Delta p \\ge \\frac{\\hbar}{2}",
    development:
      "Simulated note: historical attributions and dates are intentionally omitted from this synthetic dossier.",
    modern:
      "The same reciprocal-spread reasoning appears in quantum optics, time-frequency analysis and information theory.",
    limitation:
      "The inequality concerns statistical spreads over ensembles; it does not forbid a single measurement from having a definite outcome.",
    implication:
      "Reciprocal constraints provide a general pattern for reasoning about paired representations across dimensions.",
  },
  {
    key: "evolution",
    title: "Evolution",
    slug: "evolution",
    context:
      "A simulated investigation framing for Evolution as a population-level process of variation and differential persistence.",
    problem:
      "How can small heritable differences accumulate into complex adaptation without a planner or a predetermined goal?",
    significance:
      "Evolution supplies a mechanistic explanation for biological diversity and a general model for change under selection.",
    bottleneck:
      "Intuitive goal-directed explanations can smuggle purpose into a process that only requires variation, inheritance and differential reproduction.",
    concepts: [
      "Variation",
      "Inheritance",
      "Selection",
      "Population thinking",
    ],
    questions: [
      "Which conditions are sufficient for a population to change across generations?",
      "How can random variation produce non-random population-level outcomes?",
      "Where does the analogy between biological and cultural change break down?",
    ],
    solution:
      "The simulated resolution explains adaptation as differential persistence of heritable variation in a population, without requiring foresight.",
    mechanism:
      "The demonstration states a simplified frequency-change relation as an illustrative population model, not a complete evolutionary dynamics.",
    latex: "p_{t+1} = \\frac{p_t w_1}{p_t w_1 + (1-p_t) w_2}",
    development:
      "Simulated note: no dated historical sequence or real citations are invented for this synthetic demonstration.",
    modern:
      "Modern evolutionary theory integrates genetics, development, ecology and stochastic processes.",
    limitation:
      "Selection is not the only evolutionary force; drift, gene flow and developmental constraints also shape outcomes.",
    implication:
      "Population-level reasoning clarifies how local rules generate global order without central control.",
  },
  {
    key: "game theory",
    title: "Game Theory",
    slug: "game-theory",
    context:
      "A simulated investigation framing for Game Theory as the study of interdependent decisions.",
    problem:
      "How should an agent choose when outcomes depend on the choices of others, and what does it mean for a strategy profile to be stable?",
    significance:
      "Game theory models strategic reasoning in economics, biology, computer science and social interaction.",
    bottleneck:
      "Individual rationality does not automatically produce collectively desirable outcomes, and multiple equilibria can coexist.",
    concepts: [
      "Strategy profiles",
      "Best responses",
      "Equilibrium",
      "Cooperation and repeated interaction",
    ],
    questions: [
      "What makes a strategy profile stable against unilateral deviation?",
      "Why can individually rational choices produce a worse collective outcome?",
      "How does repetition or communication change what rational players can sustain?",
    ],
    solution:
      "The simulated resolution characterizes stability through mutual best responses and shows how repeated interaction can support cooperative profiles.",
    mechanism:
      "The demonstration illustrates a payoff matrix as a structured table of interdependent outcomes.",
    latex: "u_i(s_i^*, s_{-i}^*) \\ge u_i(s_i, s_{-i}^*)",
    development:
      "Simulated note: this fixture omits dated historical claims and real citations by design.",
    modern:
      "Algorithmic game theory, mechanism design and multi-agent learning extend equilibrium reasoning to large and dynamic settings.",
    limitation:
      "Predictions depend on assumptions about information, rationality and the rules of the game; small changes can alter equilibria.",
    implication:
      "Strategic interdependence is a recurring pattern across social, biological and computational dimensions.",
  },
  {
    key: "information theory",
    title: "Information Theory",
    slug: "information-theory",
    context:
      "A simulated investigation framing for Information Theory: quantifying uncertainty, compression and reliable communication.",
    problem:
      "How can information be measured independently of meaning, and what limits govern compression and transmission over noisy channels?",
    significance:
      "Information theory provides a common currency for communication, cryptography, statistics and machine learning.",
    bottleneck:
      "Everyday notions of information are ambiguous; a rigorous measure must capture surprise and distinguish content from representation.",
    concepts: [
      "Entropy",
      "Redundancy",
      "Channel capacity",
      "Error correction",
    ],
    questions: [
      "What properties should a measure of surprise satisfy?",
      "Why can some messages be compressed while others cannot?",
      "How does noise limit the rate at which information can be sent reliably?",
    ],
    solution:
      "The simulated resolution measures information as uncertainty reduction and derives rate limits from the statistics of sources and channels.",
    mechanism:
      "The illustrative formula gives entropy as an expected surprisal, demonstrating the shape of the measure.",
    latex: "H(X) = -\\sum_x p(x) \\log_2 p(x)",
    development:
      "Simulated note: no dated historical claims or real citations are asserted in this synthetic fixture.",
    modern:
      "Network information theory, coding theory and information-theoretic privacy build on the same foundational trade-offs.",
    limitation:
      "Shannon information is not semantic meaning; two messages can carry the same measured information with very different significance.",
    implication:
      "Information measures offer a bridge between mathematics, communication engineering and cognition.",
  },
  {
    key: "public-key cryptography",
    title: "Public-Key Cryptography",
    slug: "public-key-cryptography",
    context:
      "A simulated investigation framing for Public-Key Cryptography: enabling secure communication without a pre-shared secret.",
    problem:
      "How can two parties who have never shared a secret establish confidential communication over an observable channel?",
    significance:
      "Public-key methods underpin secure internet traffic, digital signatures and trust in distributed systems.",
    bottleneck:
      "Traditional symmetric encryption requires a shared secret, creating a circular problem when the channel is public.",
    concepts: [
      "Trapdoor functions",
      "Key exchange",
      "Digital signatures",
      "Computational hardness",
    ],
    questions: [
      "What property must a mathematical operation have to be easy in one direction and hard to invert privately?",
      "How can public values be combined so that both parties compute a shared secret?",
      "Why is computational hardness central to security claims?",
    ],
    solution:
      "The simulated resolution uses asymmetric mathematical relationships and one-way computations, combined with carefully chosen hardness assumptions.",
    mechanism:
      "The demonstration shows a conceptual trapdoor relation rather than a deployable protocol or parameter set.",
    latex: "c = m^e \\bmod n, \\qquad m = c^d \\bmod n",
    development:
      "Simulated note: historical attributions and dates are omitted because this is synthetic demonstration content.",
    modern:
      "Modern systems combine asymmetric primitives with symmetric ciphers, authenticated key exchange and post-quantum candidates.",
    limitation:
      "Security is conditional on hardness assumptions and implementation correctness; a broken assumption or implementation can defeat the scheme.",
    implication:
      "Public-key cryptography shows how mathematical structure can substitute for a trusted private channel.",
  },
];

const observationProfileByKey = new Map(
  observationProfiles.map((profile) => [profile.key, profile]),
);
const OBSERVATION_PROFILES_BY_INDEX = observationProfiles;

function buildObservationFixture(
  profile: ObservationProfile,
  index: number,
): SimulatedResearchFixture {
  const sourceIds = observationSourceIds(index);
  const pre = sourceRecord(
    sourceIds.pre,
    `Simulated pre-reveal briefing: ${profile.title}`,
    profile.slug,
    "pre",
    "pre_reveal",
    `Spoiler-free demonstration framing for ${profile.title}. Synthetic content; not a real reference.`,
  );
  const post = sourceRecord(
    sourceIds.post,
    `Simulated post-reveal dossier: ${profile.title}`,
    profile.slug,
    "post",
    "post_reveal",
    `Post-reveal demonstration analysis for ${profile.title}. Synthetic content; not a real reference.`,
  );

  const stage1 = parseContract(
    stage1Schema,
    {
      schemaVersion: 1,
      originators: [
        {
          name: "Demonstration investigators (synthetic)",
          context: paragraph(
            "Placeholder originator entry. This simulated dossier does not attribute discoveries to real people or invent historical dates.",
          ),
          sourceIds: [sourceIds.pre],
        },
      ],
      historicalPeriod: "Not assigned (simulated demonstration dossier)",
      originalContext: blocks(
        paragraph(profile.context),
        paragraph(
          "Synthetic demonstration content only. No external provider was called and no factual citation is implied.",
        ),
      ),
      significance: paragraph(profile.significance),
      bottleneck: paragraph(profile.bottleneck),
      problemStatement: blocks(
        paragraph(profile.problem),
        heading("Relevant concepts"),
        list(profile.concepts),
        definition(
          profile.title,
          `Demonstration topic under investigation: ${profile.problem}`,
        ),
      ),
      investigationQuestions: profile.questions.map((question) =>
        paragraph(question),
      ),
      sourceIds: [sourceIds.pre],
    },
    "simulated Stage 1 fixture",
  );

  const stage2 = parseContract(
    stage2Schema,
    {
      schemaVersion: 1,
      coreSolution: blocks(
        heading("Established solution (simulated)"),
        paragraph(profile.solution),
      ),
      mechanism: blocks(
        heading("Illustrative mechanism"),
        paragraph(profile.mechanism),
        mathBlock(profile.latex),
        paragraph(
          "The displayed expression is demonstration mathematics for a simulated dossier and is not a verified derivation.",
        ),
      ),
      timeline: [],
      originalBreakthrough: null,
      intermediateWorkarounds: [paragraph(profile.development)],
      modernDevelopments: [paragraph(profile.modern)],
      limitations: [
        paragraph(profile.limitation),
        paragraph(
          "Simulated demonstration content only: this dossier was produced from deterministic local fixtures, not by an AI provider, and has not been fact-checked against external sources.",
        ),
      ],
      crossDimensionalFraming: [
        blocks(
          heading("Across dimensions"),
          paragraph(profile.implication),
        ),
      ],
      claims: [
        {
          text: blocks(
            paragraph(profile.solution),
            paragraph(profile.mechanism),
          ),
          sourceIds: [sourceIds.pre, sourceIds.post],
          evidenceType: "interpretation",
          verification: "partial",
        },
        {
          text: paragraph(profile.modern),
          sourceIds: [sourceIds.post],
          evidenceType: "hypothesis",
          verification: "uncertain",
        },
      ],
      sourceIds: [sourceIds.pre, sourceIds.post],
    },
    "simulated Stage 2 fixture",
  );

  return {
    fixtureKey: `obs:${profile.key}`,
    entityType: "observation",
    displayTitle: profile.title,
    stage1,
    stage2,
    sources: [pre, post],
    provenance: {
      source: "simulated-demo",
      generator: "deterministic-fixtures",
      generatorVersion: "1",
    },
  };
}

function observationFixtureIndex(fixtureKey: string): number | null {
  const key = fixtureKey.startsWith("obs:")
    ? fixtureKey.slice(4)
    : fixtureKey;
  const index = OBSERVATION_PROFILES_BY_INDEX.findIndex(
    (profile) => profile.key === key,
  );
  return index >= 0 ? index : null;
}

export function resolveObservationFixture(
  title: string,
): SimulatedResearchFixture | null {
  const profile = observationProfileByKey.get(normalizeTitle(title));
  if (!profile) return null;
  const index = observationProfiles.indexOf(profile);
  return buildObservationFixture(profile, index);
}

export function observationFixtureKeyForTitle(title: string): string | null {
  const profile = observationProfileByKey.get(normalizeTitle(title));
  return profile ? `obs:${profile.key}` : null;
}

interface ConnectionProfile {
  readonly key: string;
  readonly members: readonly string[];
  readonly slug: string;
  readonly context: string;
  readonly problem: string;
  readonly significance: string;
  readonly bottleneck: string;
  readonly questions: readonly string[];
  readonly shared: readonly string[];
  readonly similarities: readonly string[];
  readonly differences: readonly string[];
  readonly analogyLimits: readonly string[];
  readonly solution: string;
  readonly mechanism: string;
  readonly latex: string;
  readonly development: string;
  readonly modern: string;
  readonly limitation: string;
  readonly implication: string;
}

const connectionProfiles: readonly ConnectionProfile[] = [
  {
    key: "light|music",
    members: ["Light", "Music"],
    slug: "light-music",
    context:
      "A simulated relationship dossier examining how Light and Music share wave-like structure while differing in medium, perception and mathematical description.",
    problem:
      "Which structural features genuinely transfer from light waves to musical sound, and which are misleading analogies?",
    significance:
      "The Light–Music relationship is a classic bridge between physics and the arts, useful for testing when a shared mathematical form explains real behavior.",
    bottleneck:
      "Both domains involve frequency and resonance, but visual light and perceived music differ in spectrum, detection and cultural interpretation.",
    questions: [
      "What wave quantities appear in both domains, and what changes between them?",
      "Where does the analogy between color and pitch succeed or fail?",
      "How does human perception transform physical frequency into artistic structure?",
    ],
    shared: [
      "Both can be described through frequency, wavelength and superposition.",
      "Both exhibit resonance and interference under appropriate conditions.",
    ],
    similarities: [
      "Both link frequency ratios to structured distinctions: spectral distinctions in light and pitch intervals in music.",
      "Both are shaped by propagation through a medium or field and by boundary interactions.",
    ],
    differences: [
      "Light is itself the physical phenomenon, while musical sound is a perceptual interpretation of acoustic vibration.",
      "Musical structure includes learned conventions that have no direct counterpart in electromagnetic frequency.",
    ],
    analogyLimits: [
      "Color is not simply a logarithmic pitch scale; perception involves multiple receptor types and context.",
      "Treating harmony as a pure law of physics ignores cultural and timbral factors.",
    ],
    solution:
      "The simulated resolution treats the relationship as a shared wave-mathematical core with domain-specific realization: physical field propagation for light and acoustic-perceptual mediation for music.",
    mechanism:
      "The demonstration compares frequency ratios in both domains using a shared frequency variable, emphasizing structural transfer rather than identity.",
    latex: "f = \\frac{v}{\\lambda}",
    development:
      "Simulated note: this relationship dossier contains no dated historical claims or real citations.",
    modern:
      "Modern acoustics and optics both use Fourier methods, while music perception adds psychoacoustic and cultural layers.",
    limitation:
      "Shared mathematics does not imply shared mechanisms; the analogy must be checked against the material and perceptual details of each domain.",
    implication:
      "Cross-dimensional reasoning improves when formal similarities are separated from mechanistic and interpretive differences.",
  },
  {
    key: "light|wave phenomena",
    members: ["Light", "Wave Phenomena"],
    slug: "light-wave-phenomena",
    context:
      "A simulated relationship dossier connecting Light to the general theory of Wave Phenomena.",
    problem:
      "How does treating light as a wave explain interference and diffraction, and where does the wave model reach its limits?",
    significance:
      "Light is a canonical test case for wave reasoning and for recognizing when additional structure is required.",
    bottleneck:
      "Wave behavior explains propagation and interference but must be reconciled with discrete energy exchange.",
    questions: [
      "Which wave properties are needed to predict bright and dark interference bands?",
      "What boundary conditions and approximations apply to optical waves?",
      "What evidence forces a description beyond a classical wave model?",
    ],
    shared: [
      "Superposition and phase differences govern interference in both the general wave framework and light.",
      "Wavelength, frequency and propagation speed are linked by a common relation.",
    ],
    similarities: [
      "Light exhibits diffraction and interference patterns predicted by wave structure.",
      "Both domains use linear superposition as a central analytical tool.",
    ],
    differences: [
      "Light propagates as an electromagnetic field in vacuum; mechanical wave phenomena require a physical medium or coupled oscillators.",
      "Quantum light introduces discrete detection events not present in elementary classical wave models.",
    ],
    analogyLimits: [
      "The mechanical-wave analogy should not be read as requiring an ether medium for light.",
      "Classical wave amplitude does not directly equal photon number in every detection context.",
    ],
    solution:
      "The simulated resolution identifies light as an electromagnetic wave within the general wave framework, with quantum effects marking the limit of the classical analogy.",
    mechanism:
      "The demonstration shows the wave speed relation and an illustrative phase difference condition for interference.",
    latex: "\\Delta \\phi = \\frac{2\\pi}{\\lambda} \\Delta L",
    development:
      "Simulated note: this dossier is synthetic demonstration content with no historical attributions.",
    modern:
      "Optics now combines classical electromagnetism, quantum optics and photonic engineering while preserving the wave framework for many regimes.",
    limitation:
      "The classical wave picture is approximate in low-intensity or high-energy regimes where discrete detection becomes essential.",
    implication:
      "Wave structure serves as a transferable modeling language while its limits reveal where new physics enters.",
  },
  {
    key: "wave phenomena|fourier analysis",
    members: ["Wave Phenomena", "Fourier Analysis"],
    slug: "wave-phenomena-fourier-analysis",
    context:
      "A simulated relationship dossier linking Wave Phenomena to Fourier Analysis as its natural decomposition framework.",
    problem:
      "Why do sinusoidal components provide a privileged basis for analyzing and synthesizing wave behavior?",
    significance:
      "The relationship turns complex wave problems into independent component problems, enabling prediction and computation.",
    bottleneck:
      "Superposition is easy to state, but choosing a basis that respects linear dynamics and boundary conditions requires structural insight.",
    questions: [
      "What property makes sinusoidal components behave independently under linear wave equations?",
      "How do boundary conditions select discrete or continuous frequency spectra?",
      "What breaks when the wave system is nonlinear or time-varying?",
    ],
    shared: [
      "Linear superposition in wave systems aligns with Fourier synthesis and analysis.",
      "Phase and frequency described by Fourier components determine interference outcomes.",
    ],
    similarities: [
      "Both use orthogonal components to represent complex structure.",
      "Both connect local differential behavior with global frequency structure.",
    ],
    differences: [
      "Wave phenomena describe physical or mathematical dynamics; Fourier analysis is a representation and decomposition technique applicable beyond waves.",
      "Nonlinear waves may not be representable as independent Fourier modes.",
    ],
    analogyLimits: [
      "Not every Fourier decomposition corresponds to a physically allowed wave state.",
      "Sharp localization in time or space requires broad frequency content.",
    ],
    solution:
      "The simulated resolution explains that Fourier components diagonalize linear wave evolution, so each mode carries phase and amplitude independently except where coupling or nonlinearity intervenes.",
    mechanism:
      "The demonstration writes a wave profile as a sum of complex exponential components, illustrating the shared structure.",
    latex: "u(x,t) = \\sum_n c_n e^{i(k_n x - \\omega_n t)}",
    development:
      "Simulated note: no dated historical claims are made in this synthetic relationship dossier.",
    modern:
      "Spectral methods, fast transforms, wavelets and dispersion analysis extend Fourier reasoning to modern computational physics.",
    limitation:
      "Nonlinearity, dispersion and time-varying media can couple modes, making a fixed Fourier basis insufficient on its own.",
    implication:
      "Choosing the right representation can reveal the hidden independence of a complex physical process.",
  },
  {
    key: "fourier analysis|signal processing",
    members: ["Fourier Analysis", "Signal Processing"],
    slug: "fourier-analysis-signal-processing",
    context:
      "A simulated relationship dossier connecting Fourier Analysis to Signal Processing practice.",
    problem:
      "How does frequency-domain representation support filtering, sampling and reconstruction of real signals?",
    significance:
      "The relationship underpins practical audio, imaging and communication systems.",
    bottleneck:
      "Real signals are finite and sampled, so continuous idealizations must be matched to discrete computations and noise.",
    questions: [
      "How does filtering appear differently in time and frequency domains?",
      "What constraints does sampling impose on the frequencies a discrete system can represent?",
      "When is a time-frequency representation better than a global Fourier view?",
    ],
    shared: [
      "Convolution in time corresponds to multiplication in frequency.",
      "Bandwidth and frequency content determine what operations are feasible.",
    ],
    similarities: [
      "Both treat signals as structured combinations of elementary components.",
      "Both rely on orthogonality and transform inversion for reconstruction.",
    ],
    differences: [
      "Fourier analysis is a mathematical framework; signal processing includes hardware, algorithms, noise and engineering trade-offs.",
      "Practical filters must respect causality, delay and finite precision.",
    ],
    analogyLimits: [
      "Ideal brick-wall filters are not realizable without non-causal behavior or long delay.",
      "A global frequency picture hides transient events.",
    ],
    solution:
      "The simulated resolution pairs transform-domain design with practical constraints, showing how filtering, sampling and reconstruction are chosen together.",
    mechanism:
      "The demonstration states the sampling condition as an illustrative bridge between continuous band-limited signals and discrete processing.",
    latex: "f_s \\ge 2 B",
    development:
      "Simulated note: this dossier is synthetic demonstration content without dated historical attributions.",
    modern:
      "Modern systems use FFTs, adaptive filters, sparse methods and learned models while still respecting sampling and noise constraints.",
    limitation:
      "Transform-domain elegance does not remove physical limits from finite sampling, noise or latency.",
    implication:
      "The relationship shows how abstract mathematics becomes engineering constraints once real measurements enter.",
  },
  {
    key: "fourier analysis|music",
    members: ["Fourier Analysis", "Music"],
    slug: "fourier-analysis-music",
    context:
      "A simulated relationship dossier examining how Fourier Analysis illuminates musical timbre, harmony and rhythm.",
    problem:
      "How does decomposing sound into frequency components explain the difference between pitch, timbre and harmonic texture?",
    significance:
      "Spectral reasoning connects acoustic structure to musical perception and synthesis.",
    bottleneck:
      "Musical meaning involves time, culture and perception, while a basic Fourier spectrum describes a stationary frequency distribution.",
    questions: [
      "How do the amplitudes of harmonics shape the timbre of an instrument?",
      "Why can two sounds with the same pitch differ dramatically in character?",
      "What information is lost when a sound is represented only by its global spectrum?",
    ],
    shared: [
      "Musical tones and Fourier components both organize around frequency and harmonic structure.",
      "Superposition explains how complex timbres arise from simpler partials.",
    ],
    similarities: [
      "Harmonic series and Fourier series both decompose patterns into integer-multiple components.",
      "Analysis and synthesis connect listening with mathematical representation.",
    ],
    differences: [
      "Music involves temporal phrasing and cultural expectation that a static spectrum does not capture.",
      "Perceived pitch can arise from missing fundamentals through perceptual grouping.",
    ],
    analogyLimits: [
      "Equating musical consonance with a single spectral ratio ignores timbre and context.",
      "A Fourier transform is not a model of how listeners experience time.",
    ],
    solution:
      "The simulated resolution uses Fourier decomposition to explain timbre and harmonic content while treating musical structure as a time-dependent, perceptual and cultural layer.",
    mechanism:
      "The demonstration represents a tone as a sum of harmonic partials with weighted amplitudes.",
    latex: "s(t) = \\sum_n a_n \\sin(2\\pi n f_0 t + \\phi_n)",
    development:
      "Simulated note: no real historical claims or citations are asserted by this fixture.",
    modern:
      "Time-frequency analysis, synthesis and computational musicology combine spectral tools with perceptual and cultural models.",
    limitation:
      "A global spectrum summarizes stationary content but misses phrasing, transients and learned musical meaning.",
    implication:
      "Music demonstrates how formal spectral structure and embodied meaning can be studied as interacting layers.",
  },
  {
    key: "fourier analysis|uncertainty principle",
    members: ["Fourier Analysis", "Uncertainty Principle"],
    slug: "fourier-analysis-uncertainty-principle",
    context:
      "A simulated relationship dossier examining the shared reciprocal-spread structure behind Fourier Analysis and the Uncertainty Principle.",
    problem:
      "Why does narrowing a signal in one domain necessarily broaden it in the conjugate domain?",
    significance:
      "The relationship exposes a general mathematical trade-off that reappears across quantum mechanics, acoustics and data analysis.",
    bottleneck:
      "The physical uncertainty principle is often conflated with a measurement disturbance, while the underlying Fourier relation is a property of representations.",
    questions: [
      "How does the width of a localized pulse relate to its spectral bandwidth?",
      "Which part of the uncertainty principle follows from Fourier structure alone?",
      "What additional physical interpretation is needed to connect the inequality to measurement?",
    ],
    shared: [
      "Both domains involve reciprocal spread between a representation and its transform.",
      "Localization in one domain trades against localization in the conjugate domain.",
    ],
    similarities: [
      "Both use transform pairs and inner-product structure to relate paired descriptions.",
      "Both express a lower bound on the product of widths.",
    ],
    differences: [
      "Fourier reciprocity is a theorem about functions; the quantum uncertainty principle adds physical interpretation of conjugate observables.",
      "Physical measurement disturbance is a separate operational issue from intrinsic state spread.",
    ],
    analogyLimits: [
      "Treating quantum uncertainty merely as noisy measurement obscures its representation-theoretic core.",
      "Not every Fourier inequality carries dimensional Planck-scale constants.",
    ],
    solution:
      "The simulated resolution shows that Fourier reciprocity provides the mathematical skeleton; quantum theory identifies physical conjugate observables and constants.",
    mechanism:
      "The demonstration states the reciprocal-spread inequality as an illustrative structural bound.",
    latex: "\\Delta t \\, \\Delta \\omega \\ge \\frac{1}{2}",
    development:
      "Simulated note: this synthetic dossier does not assert dated historical events or real citations.",
    modern:
      "The same trade-off shapes time-frequency analysis, quantum optics and information-theoretic limits.",
    limitation:
      "Inequalities bound statistical spreads; they do not by themselves prescribe measurement protocols or resolve interpretive debates.",
    implication:
      "Recognizing shared mathematical structure helps distinguish universal constraints from domain-specific interpretation.",
  },
  {
    key: "evolution|game theory",
    members: ["Evolution", "Game Theory"],
    slug: "evolution-game-theory",
    context:
      "A simulated relationship dossier connecting Evolution and Game Theory through strategic interaction and differential persistence.",
    problem:
      "How can game-theoretic stability illuminate which traits persist in evolving populations, and where does the analogy fail?",
    significance:
      "Evolutionary game theory models how frequency-dependent selection shapes strategies in biology and social systems.",
    bottleneck:
      "Biological evolution operates on populations and inheritance, while classical game theory models rational agents; the bridge requires careful interpretation.",
    questions: [
      "When does a stable strategy correspond to an evolutionarily persistent trait?",
      "How does frequency-dependent payoff change the meaning of 'best' strategy?",
      "How do random drift and finite populations alter game-theoretic predictions?",
    ],
    shared: [
      "Both analyze how the success of a strategy depends on the strategies of others.",
      "Both study stable profiles that resist invasion or unilateral deviation.",
    ],
    similarities: [
      "Evolutionary stability and Nash equilibrium are related stability concepts under specified assumptions.",
      "Replicator dynamics formalizes population change using payoff differences.",
    ],
    differences: [
      "Evolution acts through reproduction and inheritance, not deliberate choice.",
      "Finite populations, mutation and drift introduce stochastic effects absent in deterministic equilibrium analysis.",
    ],
    analogyLimits: [
      "Not every biological interaction has fixed payoffs or a well-mixed population.",
      "Cultural evolution introduces transmission mechanisms beyond genetic inheritance.",
    ],
    solution:
      "The simulated resolution uses frequency-dependent selection to connect stable strategy profiles with persistent population traits, while retaining ecology and drift as limits of the analogy.",
    mechanism:
      "The demonstration writes a simplified replicator-style update for strategy frequency.",
    latex: "\\dot{p} = p (f_A - \\bar{f})",
    development:
      "Simulated note: this relationship dossier avoids dated historical claims and real citations.",
    modern:
      "Evolutionary game theory now addresses cooperation, signaling, finite populations and multi-level selection.",
    limitation:
      "Equilibrium concepts are predictive only under assumptions about interaction structure, inheritance and population size.",
    implication:
      "The relationship shows how strategic and population-level reasoning can illuminate each other without collapsing into one metaphor.",
  },
  {
    key: "information theory|public-key cryptography",
    members: ["Information Theory", "Public-Key Cryptography"],
    slug: "information-theory-public-key-cryptography",
    context:
      "A simulated relationship dossier linking Information Theory to Public-Key Cryptography through uncertainty, secrecy and hardness.",
    problem:
      "How do information-theoretic limits differ from computational security assumptions in public-key systems?",
    significance:
      "The relationship clarifies why practical public-key cryptography relies on computational hardness rather than perfect secrecy.",
    bottleneck:
      "Information-theoretic secrecy requires conditions often impossible without a pre-shared secret, while public-key methods accept computational assumptions.",
    questions: [
      "What does perfect secrecy require about the ciphertext relative to the message?",
      "How can computational hardness permit security without information-theoretic secrecy?",
      "Which security guarantees survive if a hardness assumption fails?",
    ],
    shared: [
      "Both quantify uncertainty and the limits of distinguishing messages.",
      "Both study how structured transformations affect what an observer can infer.",
    ],
    similarities: [
      "Entropy and computational indistinguishability both describe limits on information leakage.",
      "Error correction and cryptography both exploit redundancy and structured encoding.",
    ],
    differences: [
      "Perfect secrecy is an information-theoretic property; public-key secrecy is computational and assumption-dependent.",
      "The observer's computational power is irrelevant for perfect secrecy but central for public-key security.",
    ],
    analogyLimits: [
      "Shannon secrecy should not be used as a blanket proof of computational protocol security.",
      "Hash functions and trapdoors require assumptions that are not direct consequences of entropy bounds.",
    ],
    solution:
      "The simulated resolution separates information-theoretic limits from computational assumptions, showing how public-key protocols combine asymmetric hardness with symmetric efficiency.",
    mechanism:
      "The demonstration presents a conceptual trapdoor relation and an entropy definition as distinct lenses on secrecy.",
    latex: "H(M \\mid C) = H(M)",
    development:
      "Simulated note: no dated historical claims or real citations are asserted by this fixture.",
    modern:
      "Post-quantum cryptography and information-theoretic key agreement explore how much security can be retained under stronger adversary models.",
    limitation:
      "A protocol is only as strong as its assumptions and implementation; entropy bounds alone do not certify practical systems.",
    implication:
      "Comparing information-theoretic and computational perspectives sharpens what a security claim actually guarantees.",
  },
  {
    key: "light|music|wave phenomena",
    members: ["Light", "Music", "Wave Phenomena"],
    slug: "light-music-wave-phenomena",
    context:
      "A simulated multi-member relationship dossier uniting Light, Music and Wave Phenomena around shared wave structure and contrasting realizations.",
    problem:
      "What is gained and lost by treating light, musical sound and general wave phenomena as three instances of one intellectual structure?",
    significance:
      "The three-way relationship tests whether a shared mathematical framework can support transfer while respecting domain-specific mechanisms and perception.",
    bottleneck:
      "A single wave vocabulary can hide different media, detection mechanisms and interpretive layers across optics, acoustics and general wave theory.",
    questions: [
      "Which wave properties are genuinely invariant across all three members?",
      "How does the role of perception differ between light and music?",
      "Where does the general wave model become too abstract to predict domain-specific behavior?",
      "What would a careful cross-dimensional explanation need to keep separate?",
    ],
    shared: [
      "All three members can be organized around frequency, wavelength, phase and superposition.",
      "Interference and resonance connect the general wave framework to both light and musical sound.",
    ],
    similarities: [
      "Light and musical sound both exhibit pitch-like or spectral distinctions tied to frequency structure.",
      "The general wave framework supplies a common mathematical language for propagation and composition.",
    ],
    differences: [
      "Light is a physical electromagnetic phenomenon; music is a perceptual and cultural organization of sound; wave phenomena is a general modeling category.",
      "Optical detection and auditory perception impose different transformations on frequency information.",
    ],
    analogyLimits: [
      "A three-way analogy should not assume that musical harmony is simply the optics of color or a direct law of physics.",
      "General wave equations are idealized models; each domain adds its own constitutive relations and boundary conditions.",
    ],
    solution:
      "The simulated resolution identifies a shared wave-mathematical core while assigning each member a distinct realization: physical electromagnetic field, acoustic-perceptual practice, and general dynamical framework.",
    mechanism:
      "The demonstration compares the common wave relation across the three members and treats differences as domain-specific realizations rather than contradictions.",
    latex: "v = f \\lambda",
    development:
      "Simulated note: this multi-member synthetic dossier does not assert dated historical claims or real citations.",
    modern:
      "Computational optics, acoustics and signal analysis increasingly share spectral tools while preserving domain-specific models and perceptual research.",
    limitation:
      "A shared formal core cannot substitute for domain evidence; transfer claims require checking mechanisms, measurements and interpretation separately.",
    implication:
      "Multi-member reasoning is most rigorous when it states exactly which structure transfers and which differences remain irreducible.",
  },
  {
    key: "fourier analysis|music|signal processing",
    members: ["Fourier Analysis", "Music", "Signal Processing"],
    slug: "fourier-analysis-music-signal-processing",
    context:
      "A simulated multi-member relationship dossier connecting Fourier Analysis, Music and Signal Processing through spectral representation and practical sound manipulation.",
    problem:
      "How does spectral representation connect mathematical decomposition, musical content and practical audio processing?",
    significance:
      "The three-way bridge links abstract transform theory to audible structure and engineering workflows.",
    bottleneck:
      "Spectral tools are powerful but finite, time-varying and perceptual constraints mean that a single frequency-domain view cannot answer every musical or engineering question.",
    questions: [
      "Which spectral features correspond to musically meaningful properties?",
      "How do practical filters and sampling constraints affect audible outcomes?",
      "When do time-frequency methods outperform a global Fourier view?",
    ],
    shared: [
      "All three members use frequency structure as an organizing lens.",
      "Superposition and transform pairs connect synthesis with analysis in each domain.",
    ],
    similarities: [
      "Fourier decomposition explains timbre and enables audio filtering and synthesis.",
      "Signal-processing constraints determine what spectral operations are realizable in practice.",
    ],
    differences: [
      "Fourier analysis is mathematical, signal processing is engineering, and music is perceptual-cultural practice.",
      "Musical significance cannot be reduced to spectral energy alone.",
    ],
    analogyLimits: [
      "A clean spectrum does not automatically produce a pleasing or meaningful musical result.",
      "Idealized transform operations may violate causality, latency or finite-precision constraints.",
    ],
    solution:
      "The simulated resolution treats the trio as layers: Fourier analysis supplies representation, signal processing supplies realizable transformations, and music supplies perceptual and cultural evaluation.",
    mechanism:
      "The demonstration links harmonic synthesis with sampling and transform-domain filtering as an illustrative chain.",
    latex: "y(t) = (h * x)(t) \\quad \\longleftrightarrow \\quad Y(\\omega) = H(\\omega) X(\\omega)",
    development:
      "Simulated note: this synthetic multi-member dossier contains no dated historical assertions or real citations.",
    modern:
      "Modern audio systems combine fast transforms, adaptive processing and perceptual models in one pipeline.",
    limitation:
      "Representation, implementation and perception are distinct layers; optimizing one does not guarantee the others.",
    implication:
      "The relationship clarifies how abstract mathematics becomes engineering and then lived perceptual experience.",
  },
];

function connectionKeyForProfile(profile: ConnectionProfile): string {
  return profile.members.map(normalizeTitle).sort().join("|");
}

const connectionProfileByKey = new Map(
  connectionProfiles.map((profile, index) => [
    connectionKeyForProfile(profile),
    { profile, index },
  ]),
);

export function connectionFixtureKeyForTitles(
  titles: readonly string[],
): string | null {
  const normalized = titles.map(normalizeTitle).sort();
  const key = normalized.join("|");
  return connectionProfileByKey.has(key) ? `conn:${key}` : null;
}

function buildConnectionFixture(
  profile: ConnectionProfile,
  index: number,
): SimulatedResearchFixture {
  const canonicalKey = connectionKeyForProfile(profile);
  const sourceIds = connectionSourceIds(index);
  const displayTitle = profile.members.join(" ↔ ");
  const pre = sourceRecord(
    sourceIds.pre,
    `Simulated pre-reveal relationship briefing: ${displayTitle}`,
    profile.slug,
    "rel",
    "pre_reveal",
    `Spoiler-free relationship framing for ${displayTitle}. Synthetic content; not a real reference.`,
  );
  const post = sourceRecord(
    sourceIds.post,
    `Simulated post-reveal relationship dossier: ${displayTitle}`,
    profile.slug,
    "rel",
    "post_reveal",
    `Post-reveal relationship analysis for ${displayTitle}. Synthetic content; not a real reference.`,
  );

  const stage1 = parseContract(
    stage1Schema,
    {
      schemaVersion: 1,
      originators: [
        {
          name: "Demonstration relationship investigators (synthetic)",
          context: paragraph(
            "Placeholder originator entry for a simulated relationship dossier. No real people or dates are attributed.",
          ),
          sourceIds: [sourceIds.pre],
        },
      ],
      historicalPeriod: "Not assigned (simulated relationship dossier)",
      originalContext: blocks(
        paragraph(profile.context),
        paragraph(
          "Synthetic demonstration content only. No external provider was called and no factual citation is implied.",
        ),
      ),
      significance: paragraph(profile.significance),
      bottleneck: paragraph(profile.bottleneck),
      problemStatement: blocks(
        paragraph(profile.problem),
        heading("Participating concepts"),
        list(profile.members),
        heading("Relationship context"),
        paragraph(profile.context),
      ),
      investigationQuestions: profile.questions.map((question) =>
        paragraph(question),
      ),
      sourceIds: [sourceIds.pre],
    },
    "simulated connection Stage 1 fixture",
  );

  const stage2 = parseContract(
    stage2Schema,
    {
      schemaVersion: 1,
      coreSolution: blocks(
        heading("Established relationship explanation (simulated)"),
        paragraph(profile.solution),
      ),
      mechanism: blocks(
        heading("Underlying structure"),
        paragraph(profile.mechanism),
        mathBlock(profile.latex),
        paragraph(
          "The displayed expression is demonstration mathematics for a simulated relationship dossier and is not a verified derivation.",
        ),
      ),
      timeline: [],
      originalBreakthrough: null,
      intermediateWorkarounds: [paragraph(profile.development)],
      modernDevelopments: [paragraph(profile.modern)],
      limitations: [
        paragraph(profile.limitation),
        paragraph(
          "Simulated demonstration content only: this relationship dossier was produced from deterministic local fixtures, not by an AI provider, and has not been fact-checked against external sources.",
        ),
      ],
      crossDimensionalFraming: [
        blocks(
          heading("Cross-dimensional implications"),
          paragraph(profile.implication),
        ),
      ],
      claims: [
        {
          text: blocks(
            paragraph(profile.solution),
            paragraph(profile.mechanism),
          ),
          sourceIds: [sourceIds.pre, sourceIds.post],
          evidenceType: "interpretation",
          verification: "partial",
        },
        {
          text: paragraph(profile.modern),
          sourceIds: [sourceIds.post],
          evidenceType: "hypothesis",
          verification: "uncertain",
        },
      ],
      sourceIds: [sourceIds.pre, sourceIds.post],
      relationshipDetails: {
        sharedPrinciples: profile.shared.map((item) => paragraph(item)),
        similarities: profile.similarities.map((item) => paragraph(item)),
        differences: profile.differences.map((item) => paragraph(item)),
        analogyLimits: profile.analogyLimits.map((item) => paragraph(item)),
        evidence: [
          {
            claim: blocks(
              paragraph(
                `Simulated evidence summary: ${profile.shared[0] ?? profile.solution}`,
              ),
            ),
            sourceIds: [sourceIds.pre, sourceIds.post],
            caveat: paragraph(
              "Synthetic demonstration evidence only; no real document supports this fixture.",
            ),
          },
        ],
      },
    },
    "simulated connection Stage 2 fixture",
  );

  return {
    fixtureKey: `conn:${canonicalKey}`,
    entityType: "connection",
    displayTitle,
    stage1,
    stage2,
    sources: [pre, post],
    provenance: {
      source: "simulated-demo",
      generator: "deterministic-fixtures",
      generatorVersion: "1",
    },
  };
}

function connectionFixtureIndex(fixtureKey: string): number | null {
  const key = fixtureKey.startsWith("conn:")
    ? fixtureKey.slice(5)
    : fixtureKey;
  const entry = connectionProfileByKey.get(key);
  return entry ? entry.index : null;
}

export function buildFixtureFromKey(
  fixtureKey: string,
): SimulatedResearchFixture | null {
  if (fixtureKey.startsWith("obs:")) {
    const index = observationFixtureIndex(fixtureKey);
    return index === null
      ? null
      : buildObservationFixture(OBSERVATION_PROFILES_BY_INDEX[index], index);
  }
  if (fixtureKey.startsWith("conn:")) {
    const index = connectionFixtureIndex(fixtureKey);
    return index === null
      ? null
      : buildConnectionFixture(connectionProfiles[index], index);
  }
  return null;
}

export function supportedSimulatedObservationTopics(): string[] {
  return observationProfiles.map((profile) => profile.title);
}

export function supportedSimulatedConnectionMembers(): string[][] {
  return connectionProfiles.map((profile) => [...profile.members]);
}

function remapInlines(
  inlines: readonly RichInline[],
  sourceIdMap: ReadonlyMap<string, UUID>,
): RichInline[] {
  return inlines.map((inline) => {
    if (inline.type !== "citation") return inline;
    const mapped = sourceIdMap.get(inline.sourceId);
    if (!mapped) {
      throw new SymposiumError(
        "validation",
        "Generated content cites a source outside its fixture.",
      );
    }
    return { ...inline, sourceId: mapped };
  });
}

function remapBlock(
  block: RichBlock,
  sourceIdMap: ReadonlyMap<string, UUID>,
): RichBlock {
  switch (block.type) {
    case "heading":
    case "math_block":
    case "code":
    case "image":
    case "entity_reference":
      return block;
    case "paragraph":
      return { ...block, inlines: remapInlines(block.inlines, sourceIdMap) };
    case "list":
      return {
        ...block,
        items: block.items.map((item) => remapInlines(item, sourceIdMap)),
      };
    case "quote":
      return {
        ...block,
        inlines: remapInlines(block.inlines, sourceIdMap),
        sourceIds: remapSourceIdList(block.sourceIds, sourceIdMap),
      };
    case "definition":
      return {
        ...block,
        explanation: remapInlines(block.explanation, sourceIdMap),
      };
    case "table":
      return {
        ...block,
        rows: block.rows.map((row) =>
          row.map((cell) => remapInlines(cell, sourceIdMap)),
        ),
      };
    case "callout":
      return {
        ...block,
        blocks: block.blocks.map((child) => {
          switch (child.type) {
            case "paragraph":
              return {
                ...child,
                inlines: remapInlines(child.inlines, sourceIdMap),
              };
            case "list":
              return {
                ...child,
                items: child.items.map((item) =>
                  remapInlines(item, sourceIdMap),
                ),
              };
            case "quote":
              return {
                ...child,
                inlines: remapInlines(child.inlines, sourceIdMap),
                sourceIds: remapSourceIdList(child.sourceIds, sourceIdMap),
              };
            case "definition":
              return {
                ...child,
                explanation: remapInlines(child.explanation, sourceIdMap),
              };
            default:
              return child;
          }
        }),
      };
  }
}

function remapSourceIdList(
  sourceIds: readonly UUID[],
  sourceIdMap: ReadonlyMap<string, UUID>,
): UUID[] {
  return sourceIds.map((sourceId) => {
    const mapped = sourceIdMap.get(sourceId);
    if (!mapped) {
      throw new SymposiumError(
        "validation",
        "Generated content cites a source outside its fixture.",
      );
    }
    return mapped;
  });
}

function remapRichBlocks(
  content: RichBlocks,
  sourceIdMap: ReadonlyMap<string, UUID>,
): RichBlocks {
  return {
    schemaVersion: 1,
    blocks: content.blocks.map((block) => remapBlock(block, sourceIdMap)),
  };
}

/**
 * Allocate a fresh UUID for every fixture source and rewrite every content
 * reference so each published revision owns immutable, revision-local sources.
 */
export function remapFixtureSources(
  fixture: SimulatedResearchFixture,
  sourceIds: ReadonlyMap<string, UUID>,
): { stage1: Stage1; stage2: Stage2 } {
  const stage1: Stage1 = {
    ...fixture.stage1,
    originators: fixture.stage1.originators.map((originator) => ({
      ...originator,
      context: remapRichBlocks(originator.context, sourceIds),
      sourceIds: remapSourceIdList(originator.sourceIds, sourceIds),
    })),
    originalContext: remapRichBlocks(fixture.stage1.originalContext, sourceIds),
    significance: remapRichBlocks(fixture.stage1.significance, sourceIds),
    bottleneck: remapRichBlocks(fixture.stage1.bottleneck, sourceIds),
    problemStatement: remapRichBlocks(
      fixture.stage1.problemStatement,
      sourceIds,
    ),
    investigationQuestions: fixture.stage1.investigationQuestions.map(
      (question) => remapRichBlocks(question, sourceIds),
    ),
    sourceIds: remapSourceIdList(fixture.stage1.sourceIds, sourceIds),
  };

  const stage2: Stage2 = {
    ...fixture.stage2,
    coreSolution: remapRichBlocks(fixture.stage2.coreSolution, sourceIds),
    mechanism: remapRichBlocks(fixture.stage2.mechanism, sourceIds),
    timeline: fixture.stage2.timeline.map((item) => ({
      ...item,
      event: remapRichBlocks(item.event, sourceIds),
      sourceIds: remapSourceIdList(item.sourceIds, sourceIds),
    })),
    originalBreakthrough: fixture.stage2.originalBreakthrough
      ? remapRichBlocks(fixture.stage2.originalBreakthrough, sourceIds)
      : null,
    intermediateWorkarounds: fixture.stage2.intermediateWorkarounds.map(
      (block) => remapRichBlocks(block, sourceIds),
    ),
    modernDevelopments: fixture.stage2.modernDevelopments.map((block) =>
      remapRichBlocks(block, sourceIds),
    ),
    limitations: fixture.stage2.limitations.map((block) =>
      remapRichBlocks(block, sourceIds),
    ),
    crossDimensionalFraming: fixture.stage2.crossDimensionalFraming.map(
      (block) => remapRichBlocks(block, sourceIds),
    ),
    claims: fixture.stage2.claims.map((claim) => ({
      ...claim,
      text: remapRichBlocks(claim.text, sourceIds),
      sourceIds: remapSourceIdList(claim.sourceIds, sourceIds),
    })),
    sourceIds: remapSourceIdList(fixture.stage2.sourceIds, sourceIds),
    ...(fixture.stage2.relationshipDetails
      ? {
          relationshipDetails: {
            sharedPrinciples:
              fixture.stage2.relationshipDetails.sharedPrinciples.map(
                (block) => remapRichBlocks(block, sourceIds),
              ),
            similarities: fixture.stage2.relationshipDetails.similarities.map(
              (block) => remapRichBlocks(block, sourceIds),
            ),
            differences: fixture.stage2.relationshipDetails.differences.map(
              (block) => remapRichBlocks(block, sourceIds),
            ),
            analogyLimits:
              fixture.stage2.relationshipDetails.analogyLimits.map((block) =>
                remapRichBlocks(block, sourceIds),
              ),
            evidence: fixture.stage2.relationshipDetails.evidence.map(
              (item) => ({
                ...item,
                claim: remapRichBlocks(item.claim, sourceIds),
                sourceIds: remapSourceIdList(item.sourceIds, sourceIds),
                caveat: item.caveat
                  ? remapRichBlocks(item.caveat, sourceIds)
                  : null,
              }),
            ),
          },
        }
      : {}),
  };

  return { stage1, stage2 };
}

function collectInlineSourceIds(
  blocksValue: RichBlocks,
  target: Set<string>,
): void {
  const visitInlines = (inlines: readonly RichInline[]) => {
    for (const inline of inlines) {
      if (inline.type === "citation") target.add(inline.sourceId);
    }
  };
  for (const block of blocksValue.blocks) {
    switch (block.type) {
      case "paragraph":
        visitInlines(block.inlines);
        break;
      case "list":
        for (const item of block.items) visitInlines(item);
        break;
      case "quote":
        visitInlines(block.inlines);
        for (const id of block.sourceIds) target.add(id);
        break;
      case "definition":
        visitInlines(block.explanation);
        break;
      case "table":
        for (const row of block.rows) {
          for (const cell of row) visitInlines(cell);
        }
        break;
      case "callout":
        for (const child of block.blocks) {
          if (child.type === "paragraph") visitInlines(child.inlines);
          if (child.type === "list") {
            for (const item of child.items) visitInlines(item);
          }
          if (child.type === "quote") {
            visitInlines(child.inlines);
            for (const id of child.sourceIds) target.add(id);
          }
          if (child.type === "definition") visitInlines(child.explanation);
        }
        break;
      default:
        break;
    }
  }
}

/**
 * Validate fixture output using the approved Zod content schemas before any
 * publication step. Also enforces source-id resolution and the Stage 1
 * spoiler boundary (Stage 1 may cite only pre-reveal fixture sources).
 */
export function validateSimulatedFixture(
  fixture: SimulatedResearchFixture,
): void {
  parseContract(stage1Schema, fixture.stage1, "generated Stage 1 research");
  parseContract(stage2Schema, fixture.stage2, "generated Stage 2 research");

  const sourceIds = new Set(fixture.sources.map((source) => source.id));
  const preRevealIds = new Set(
    fixture.sources
      .filter((source) => source.visibility === "pre_reveal")
      .map((source) => source.id),
  );

  for (const source of fixture.sources) {
    parseContract(
      sourceDtoSchema,
      {
        id: source.id,
        title: source.title,
        url: source.url,
        authors: source.authors,
        publisher: source.publisher,
        publishedAt: source.publishedAt,
        retrievedAt: source.retrievedAt,
        sourceType: source.sourceType,
        snippet: source.snippet,
        visibility: source.visibility,
        citationKey: source.citationKey,
      },
      "generated source fixture",
    );
  }

  const stage1Referenced = new Set<string>();
  for (const id of fixture.stage1.sourceIds) stage1Referenced.add(id);
  for (const originator of fixture.stage1.originators) {
    for (const id of originator.sourceIds) stage1Referenced.add(id);
    collectInlineSourceIds(originator.context, stage1Referenced);
  }
  collectInlineSourceIds(fixture.stage1.originalContext, stage1Referenced);
  collectInlineSourceIds(fixture.stage1.significance, stage1Referenced);
  collectInlineSourceIds(fixture.stage1.bottleneck, stage1Referenced);
  collectInlineSourceIds(fixture.stage1.problemStatement, stage1Referenced);
  for (const question of fixture.stage1.investigationQuestions) {
    collectInlineSourceIds(question, stage1Referenced);
  }

  for (const id of stage1Referenced) {
    if (!sourceIds.has(id)) {
      throw new SymposiumError(
        "validation",
        "Generated Stage 1 content cites an unknown source.",
      );
    }
    if (!preRevealIds.has(id)) {
      throw new SymposiumError(
        "validation",
        "Generated Stage 1 content cites a post-reveal source.",
      );
    }
  }

  const stage2Referenced = new Set<string>();
  for (const id of fixture.stage2.sourceIds) stage2Referenced.add(id);
  collectInlineSourceIds(fixture.stage2.coreSolution, stage2Referenced);
  collectInlineSourceIds(fixture.stage2.mechanism, stage2Referenced);
  for (const item of fixture.stage2.timeline) {
    for (const id of item.sourceIds) stage2Referenced.add(id);
    collectInlineSourceIds(item.event, stage2Referenced);
  }
  if (fixture.stage2.originalBreakthrough) {
    collectInlineSourceIds(fixture.stage2.originalBreakthrough, stage2Referenced);
  }
  for (const group of [
    fixture.stage2.intermediateWorkarounds,
    fixture.stage2.modernDevelopments,
    fixture.stage2.limitations,
    fixture.stage2.crossDimensionalFraming,
  ]) {
    for (const content of group) collectInlineSourceIds(content, stage2Referenced);
  }
  for (const claim of fixture.stage2.claims) {
    for (const id of claim.sourceIds) stage2Referenced.add(id);
    collectInlineSourceIds(claim.text, stage2Referenced);
  }
  if (fixture.stage2.relationshipDetails) {
    const details = fixture.stage2.relationshipDetails;
    for (const group of [
      details.sharedPrinciples,
      details.similarities,
      details.differences,
      details.analogyLimits,
    ]) {
      for (const content of group) {
        collectInlineSourceIds(content, stage2Referenced);
      }
    }
    for (const item of details.evidence) {
      for (const id of item.sourceIds) stage2Referenced.add(id);
      collectInlineSourceIds(item.claim, stage2Referenced);
      if (item.caveat) collectInlineSourceIds(item.caveat, stage2Referenced);
    }
  }
  for (const id of stage2Referenced) {
    if (!sourceIds.has(id)) {
      throw new SymposiumError(
        "validation",
        "Generated Stage 2 content cites an unknown source.",
      );
    }
  }

  if (fixture.entityType === "connection" && !fixture.stage2.relationshipDetails) {
    throw new SymposiumError(
      "validation",
      "Generated Connection research requires relationship details.",
    );
  }
  if (fixture.entityType === "observation" && fixture.stage2.relationshipDetails) {
    throw new SymposiumError(
      "validation",
      "Observation research must not include Connection relationship details.",
    );
  }
}

const SIMULATED_PROVENANCE_MARKERS = ["simulated-demo", "synthetic-demo"];

export function isSimulatedProvenance(
  provenance: Readonly<Record<string, string>> | null | undefined,
): boolean {
  if (!provenance) return false;
  const source = provenance.source ?? "";
  return SIMULATED_PROVENANCE_MARKERS.some((marker) =>
    source.toLowerCase().includes(marker),
  );
}
