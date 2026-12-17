/**
 * Fixed UUIDs for deterministic demo fixtures. Labels such as CN-01 are
 * presentation aliases only and never used as keys.
 */
export const demoIds = {
  sessionA: "demo-session-a",
  sessionB: "demo-session-b",

  workspaceA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  workspaceB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  userA: "11111111-1111-4111-8111-111111111111",
  userB: "22222222-2222-4222-8222-222222222222",

  observations: {
    light: "10000000-0000-4000-8000-000000000001",
    music: "10000000-0000-4000-8000-000000000002",
    wavePhenomena: "10000000-0000-4000-8000-000000000003",
    uncertainty: "10000000-0000-4000-8000-000000000004",
    fourier: "10000000-0000-4000-8000-000000000005",
    signalProcessing: "10000000-0000-4000-8000-000000000006",
    informationTheory: "10000000-0000-4000-8000-000000000007",
    publicKeyCryptography: "10000000-0000-4000-8000-000000000008",
    gameTheory: "10000000-0000-4000-8000-000000000009",
    evolution: "10000000-0000-4000-8000-000000000010",
    selfLight: "10000000-0000-4000-8000-000000000011",
    selfChord: "10000000-0000-4000-8000-000000000012",
    selfFourierPractice: "10000000-0000-4000-8000-000000000013",
    selfArmsRace: "10000000-0000-4000-8000-000000000014",
  },

  relationships: {
    lightMusic: "20000000-0000-4000-8000-000000000001",
    lightWave: "20000000-0000-4000-8000-000000000002",
    waveFourier: "20000000-0000-4000-8000-000000000003",
    fourierSignal: "20000000-0000-4000-8000-000000000004",
    musicFourier: "20000000-0000-4000-8000-000000000005",
    uncertaintyFourier: "20000000-0000-4000-8000-000000000006",
    evolutionGame: "20000000-0000-4000-8000-000000000007",
    infoCryptography: "20000000-0000-4000-8000-000000000008",
    selfLightToLight: "30000000-0000-4000-8000-000000000001",
    selfChordToMusic: "30000000-0000-4000-8000-000000000002",
    selfPracticeToFourier: "30000000-0000-4000-8000-000000000003",
    selfArmsToGame: "30000000-0000-4000-8000-000000000004",
    selfLightToChord: "30000000-0000-4000-8000-000000000005",
  },

  layoutA: "40000000-0000-4000-8000-000000000001",
  revisionLight: "50000000-0000-4000-8000-000000000001",
  revisionFourier: "50000000-0000-4000-8000-000000000002",
  revealFourier: "55000000-0000-4000-8000-000000000001",

  sources: {
    wavePrimer: "60000000-0000-4000-8000-000000000001",
    fourerHistory: "60000000-0000-4000-8000-000000000002",
    fourierRevealed: "60000000-0000-4000-8000-000000000003",
    lightRevealed: "60000000-0000-4000-8000-000000000004",
  },

  research: {
    lightHypothesis: "70000000-0000-4000-8000-000000000001",
  },
} as const;

export const demoRelationshipAliases: Readonly<Record<string, string>> = {
  [demoIds.relationships.lightMusic]: "CN-01",
  [demoIds.relationships.lightWave]: "CN-02",
  [demoIds.relationships.waveFourier]: "CN-03",
  [demoIds.relationships.fourierSignal]: "CN-04",
  [demoIds.relationships.musicFourier]: "CN-05",
  [demoIds.relationships.uncertaintyFourier]: "CN-06",
  [demoIds.relationships.evolutionGame]: "CN-07",
  [demoIds.relationships.infoCryptography]: "CN-08",
  [demoIds.relationships.selfLightToLight]: "SS-01",
  [demoIds.relationships.selfChordToMusic]: "SS-02",
  [demoIds.relationships.selfPracticeToFourier]: "SS-03",
  [demoIds.relationships.selfArmsToGame]: "SS-04",
  [demoIds.relationships.selfLightToChord]: "SS-05",
};

export const demoWorkspacePositions: Readonly<
  Record<string, { x: number; y: number }>
> = {
  [demoIds.observations.selfLight]: { x: 0, y: -300 },
  [demoIds.observations.selfChord]: { x: 460, y: -300 },
  [demoIds.observations.selfFourierPractice]: { x: 920, y: 600 },
  [demoIds.observations.selfArmsRace]: { x: 460, y: 900 },
  [demoIds.observations.light]: { x: 0, y: 0 },
  [demoIds.observations.uncertainty]: { x: 920, y: 0 },
  [demoIds.observations.music]: { x: 460, y: 0 },
  [demoIds.observations.wavePhenomena]: { x: 0, y: 300 },
  [demoIds.observations.fourier]: { x: 460, y: 300 },
  [demoIds.observations.signalProcessing]: { x: 920, y: 300 },
  [demoIds.observations.evolution]: { x: 0, y: 600 },
  [demoIds.observations.gameTheory]: { x: 460, y: 600 },
  [demoIds.observations.informationTheory]: { x: 1380, y: 600 },
  [demoIds.observations.publicKeyCryptography]: { x: 1380, y: 900 },
};
