export interface Sphere3DPalette {
  readonly sphereHi: string;
  readonly sphereLight: string;
  readonly sphereMid: string;
  readonly sphereDeep: string;
  readonly litHi: string;
  readonly litLight: string;
  readonly litMid: string;
  readonly litDeep: string;
  readonly halo: string;
  readonly node: string;
  readonly neighbor: string;
  readonly selected: string;
  readonly edge: string;
  readonly edgeSelected: string;
  readonly focus: string;
  readonly label: string;
  readonly accent: string;
}

const FALLBACK: Sphere3DPalette = {
  sphereHi: "#FFFFFF",
  sphereLight: "#DCDCDC",
  sphereMid: "#A6A6A6",
  sphereDeep: "#474747",
  litHi: "#FFFFFF",
  litLight: "#F4F4F4",
  litMid: "#D2D2D2",
  litDeep: "#777777",
  halo: "#F5F5F5",
  node: "#B4B4B4",
  neighbor: "#ECECEC",
  selected: "#F5F5F5",
  edge: "#8E8E8E",
  edgeSelected: "#F5F5F5",
  focus: "#E8E8E8",
  label: "#ECECEC",
  accent: "#E8E8E8",
};

/** Reads the active theme's 3D material palette from CSS custom properties. */
export function readSphere3DPalette(): Sphere3DPalette {
  if (typeof window === "undefined") return FALLBACK;
  const computed = window.getComputedStyle(document.documentElement);
  const read = (token: string, fallback: string): string => {
    const value = computed.getPropertyValue(token).trim();
    return value.length > 0 ? value : fallback;
  };
  return {
    sphereHi: read("--web-sphere-hi", FALLBACK.sphereHi),
    sphereLight: read("--web-sphere-light", FALLBACK.sphereLight),
    sphereMid: read("--web-sphere-mid", FALLBACK.sphereMid),
    sphereDeep: read("--web-sphere-deep", FALLBACK.sphereDeep),
    litHi: read("--web-sphere-lit-hi", FALLBACK.litHi),
    litLight: read("--web-sphere-lit-light", FALLBACK.litLight),
    litMid: read("--web-sphere-lit-mid", FALLBACK.litMid),
    litDeep: read("--web-sphere-lit-deep", FALLBACK.litDeep),
    halo: read("--web-sphere-halo", FALLBACK.halo),
    node: read("--web-node", FALLBACK.node),
    neighbor: read("--web-node-neighbor", FALLBACK.neighbor),
    selected: read("--web-node-selected", FALLBACK.selected),
    edge: read("--web-edge", FALLBACK.edge),
    edgeSelected: read("--web-edge-selected", FALLBACK.edgeSelected),
    focus: read("--focus-ring", FALLBACK.focus),
    label: read("--web-label", FALLBACK.label),
    accent: read("--accent", FALLBACK.accent),
  };
}
