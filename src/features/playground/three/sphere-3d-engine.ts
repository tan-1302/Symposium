import * as THREE from "three";

import type { GraphEdge, GraphNode, GraphSelection } from "@/domain/graph";
import {
  normalizeSphere3DPoint,
  type Sphere3DPoint,
  type Sphere3DPositionMap,
} from "@/domain/sphere-3d-layout";
import type { Sphere3DPalette } from "@/features/playground/three/sphere-3d-palette";

export interface Sphere3DInputData {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly positions: Sphere3DPositionMap;
  readonly order: readonly string[];
}

export interface Sphere3DAnchor {
  readonly nodeId: string;
  readonly x: number;
  readonly y: number;
  readonly visible: boolean;
  readonly flip: boolean;
}

export interface Sphere3DAnchors {
  readonly hover: Sphere3DAnchor | null;
  readonly selected: Sphere3DAnchor | null;
  readonly focused: Sphere3DAnchor | null;
}

export interface Sphere3DStats {
  readonly nodes: number;
  readonly edges: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly geometries: number;
  readonly textures: number;
  readonly sampledFrames: number;
  readonly averageFrameMs: number | null;
  readonly fps: number | null;
}

export interface Sphere3DDebugState {
  readonly hoveredNodeId: string | null;
  readonly selectedNodeId: string | null;
  readonly focusedNodeId: string | null;
  readonly draggingNodeId: string | null;
  readonly relatedNodeCount: number;
  readonly relatedEdgeCount: number;
  readonly highlightSegments: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly distance: number;
}

export interface Sphere3DCallbacks {
  onHoverNode: (node: GraphNode | null) => void;
  /** `null` means the pointer clicked empty space and selection should clear. */
  onSelectNode: (node: GraphNode | null) => void;
  onOpenNode?: (node: GraphNode) => void;
  onDragNode: (nodeId: string, point: Sphere3DPoint) => void;
  onAnchors: (anchors: Sphere3DAnchors) => void;
  onViewChange?: (view: { zoomPercent: number }) => void;
  onFirstRender?: () => void;
  onContextLost?: (reason: string) => void;
}

export interface Sphere3DEngineOptions {
  canvas: HTMLCanvasElement;
  container: HTMLElement;
  data: Sphere3DInputData;
  palette: Sphere3DPalette;
  selection: GraphSelection | null;
  reducedMotion: boolean;
  callbacks: Sphere3DCallbacks;
}

export interface Sphere3DEngine {
  updateData: (data: Sphere3DInputData) => void;
  setSelection: (selection: GraphSelection | null) => void;
  setKeyboardFocus: (nodeId: string | null) => void;
  setPalette: (palette: Sphere3DPalette) => void;
  fit: () => void;
  resetOrientation: () => void;
  zoomBy: (factor: number) => void;
  getDebug: () => Sphere3DDebug;
  dispose: () => void;
}

export interface Sphere3DDebug {
  getNodeScreenPosition: (
    id: string,
  ) => { x: number; y: number; front: boolean; visible: boolean } | null;
  getStats: () => Sphere3DStats;
  getState: () => Sphere3DDebugState;
  getPalette: () => Sphere3DPalette;
  getNodeIds: () => string[];
  getEdgeCount: () => number;
  resetFrameSamples: () => void;
}

const SPHERE_RADIUS = 1;
const FOV_DEGREES = 40;
const DEFAULT_YAW = 0.42;
const DEFAULT_PITCH = 0.16;
const PITCH_LIMIT = 1.22;
const MIN_DISTANCE = 1.9;
const MAX_DISTANCE = 6.4;
const HORIZONTAL_FIT_MARGIN = 1.16;
const EDGE_SEGMENTS = 14;
const VERTS_PER_EDGE = EDGE_SEGMENTS * 2;
const FLOATS_PER_EDGE = VERTS_PER_EDGE * 3;
const MAX_HIGHLIGHT_EDGES = 160;
const PICK_RADIUS_PX = 20;
const DRAG_THRESHOLD_PX = 4;

interface ArcRecord {
  readonly edge: GraphEdge;
  readonly batch: "solid" | "dashed";
  readonly offset: number;
}

interface PointerRecord {
  x: number;
  y: number;
}

type InteractionMode = "idle" | "orbit" | "pinch" | "node-pending" | "node-drag";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isFrontFacing(world: THREE.Vector3, camera: THREE.Camera): boolean {
  const normal = world.clone().normalize();
  const toCamera = camera.position.clone().sub(world);
  return normal.dot(toCamera) > 0.01;
}

function createGlowTexture(kind: "halo" | "ring"): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context) {
    context.clearRect(0, 0, size, size);
    const center = size / 2;
    if (kind === "halo") {
      const gradient = context.createRadialGradient(
        center,
        center,
        0,
        center,
        center,
        center,
      );
      gradient.addColorStop(0, "rgba(255,255,255,0.95)");
      gradient.addColorStop(0.32, "rgba(255,255,255,0.55)");
      gradient.addColorStop(0.62, "rgba(255,255,255,0.2)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      context.fillStyle = gradient;
      context.fillRect(0, 0, size, size);
    } else {
      context.strokeStyle = "rgba(255,255,255,0.95)";
      context.lineWidth = 5;
      context.beginPath();
      context.arc(center, center, center - 9, 0, Math.PI * 2);
      context.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createNodeBaseRadius(degree: number): number {
  const safe = Math.max(0, degree);
  return 0.016 + Math.min(1, Math.sqrt(safe) * 0.12) * 0.0105;
}

/** Writes one canonical curved relationship arc into a Float32Array. */
function writeArc(
  target: Float32Array,
  floatOffset: number,
  sourceUnit: THREE.Vector3,
  targetUnit: THREE.Vector3,
  dashed: boolean,
): void {
  const p0 = sourceUnit
    .clone()
    .multiplyScalar(SPHERE_RADIUS * 1.003);
  const p2 = targetUnit
    .clone()
    .multiplyScalar(SPHERE_RADIUS * 1.003);
  const mid = sourceUnit.clone().add(targetUnit);
  if (mid.lengthSq() < 1e-6) {
    mid.set(0, 1, 0);
  } else {
    mid.normalize();
  }
  const p1 = mid.multiplyScalar(SPHERE_RADIUS * 1.17);
  const points: THREE.Vector3[] = [];
  for (let index = 0; index <= EDGE_SEGMENTS; index += 1) {
    const t = index / EDGE_SEGMENTS;
    const inverse = 1 - t;
    points.push(
      new THREE.Vector3(
        inverse * inverse * p0.x + 2 * inverse * t * p1.x + t * t * p2.x,
        inverse * inverse * p0.y + 2 * inverse * t * p1.y + t * t * p2.y,
        inverse * inverse * p0.z + 2 * inverse * t * p1.z + t * t * p2.z,
      ),
    );
  }
  let cursor = floatOffset;
  for (let segment = 0; segment < EDGE_SEGMENTS; segment += 1) {
    const from = points[segment];
    const to = points[segment + 1];
    const hidden = dashed && segment % 2 === 1;
    if (hidden) {
      target[cursor] = from.x;
      target[cursor + 1] = from.y;
      target[cursor + 2] = from.z;
      target[cursor + 3] = from.x;
      target[cursor + 4] = from.y;
      target[cursor + 5] = from.z;
    } else {
      target[cursor] = from.x;
      target[cursor + 1] = from.y;
      target[cursor + 2] = from.z;
      target[cursor + 3] = to.x;
      target[cursor + 4] = to.y;
      target[cursor + 5] = to.z;
    }
    cursor += 6;
  }
}

function createGraticuleGeometry(): THREE.BufferGeometry {
  const vertices: number[] = [];
  const radius = SPHERE_RADIUS * 1.0015;
  const pushSegment = (a: THREE.Vector3, b: THREE.Vector3) => {
    vertices.push(a.x, a.y, a.z, b.x, b.y, b.z);
  };
  // Latitude rings.
  for (const latitudeDeg of [-60, -30, 0, 30, 60]) {
    const latitude = (latitudeDeg * Math.PI) / 180;
    const y = Math.sin(latitude) * radius;
    const ring = Math.cos(latitude) * radius;
    const steps = 56;
    let previous: THREE.Vector3 | null = null;
    for (let step = 0; step <= steps; step += 1) {
      const angle = (step / steps) * Math.PI * 2;
      const point = new THREE.Vector3(
        Math.cos(angle) * ring,
        y,
        Math.sin(angle) * ring,
      );
      if (previous) pushSegment(previous, point);
      previous = point;
    }
  }
  // Longitude meridians.
  for (let meridian = 0; meridian < 8; meridian += 1) {
    const longitude = (meridian / 8) * Math.PI * 2;
    const steps = 32;
    let previous: THREE.Vector3 | null = null;
    for (let step = 0; step <= steps; step += 1) {
      const angle = (step / steps) * Math.PI * 2;
      const point = new THREE.Vector3(
        Math.sin(angle) * Math.cos(longitude) * radius,
        Math.cos(angle) * radius,
        Math.sin(angle) * Math.sin(longitude) * radius,
      );
      if (previous) pushSegment(previous, point);
      previous = point;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  return geometry;
}

function createOrbitRingGeometry(radius: number): THREE.BufferGeometry {
  const points: number[] = [];
  const steps = 128;
  for (let step = 0; step <= steps; step += 1) {
    const angle = (step / steps) * Math.PI * 2;
    points.push(
      Math.cos(angle) * radius,
      0,
      Math.sin(angle) * radius,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(points, 3),
  );
  return geometry;
}

/**
 * Genuine three-dimensional knowledge universe rendered with Three.js:
 * perspective camera, instanced spherical meshes, studio lighting, curved
 * relationship arcs, a translucent fresnel globe shell, orbital geometry,
 * ray/projection picking, node dragging along the spherical surface and
 * on-demand rendering (no idle animation loop).
 */
export function createSphere3DEngine(
  options: Sphere3DEngineOptions,
): Sphere3DEngine {
  const { canvas, container, callbacks } = options;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    FOV_DEGREES,
    1,
    0.05,
    60,
  );
  const containerEl = container;

  let palette = options.palette;
  const reducedMotion = options.reducedMotion;
  let data: Sphere3DInputData = options.data;
  let selection: GraphSelection | null = options.selection;
  let hoveredNodeId: string | null = null;
  let focusedNodeId: string | null = null;
  let draggingNodeId: string | null = null;

  let width = 1;
  let height = 1;
  let aspect = 1;
  let mounted = true;
  let firstRenderDone = false;

  const view = { yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, distance: 3.4 };
  const target = { yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, distance: 3.4 };
  let userAdjustedZoom = false;
  let lastZoomPercent = -1;

  let rafId = 0;
  let hoverRafId = 0;
  let pendingHover: { x: number; y: number } | null = null;
  let frameStamps: number[] = [];

  const pointers = new Map<number, PointerRecord>();
  let mode: InteractionMode = "idle";
  let primaryPointerId: number | null = null;
  let pendingNodeId: string | null = null;
  let dragPointerId: number | null = null;
  let downPoint: { x: number; y: number } | null = null;
  let lastOrbitPoint: { x: number; y: number } | null = null;
  let orbitMoved = false;
  let pinchStartDistance = 0;
  let pinchStartCameraDistance = 3.4;

  // -- Static scene: lights, shell, graticule, orbit rings --------------------

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.9);
  const hemisphereLight = new THREE.HemisphereLight(0xffffff, 0x303030, 0.5);
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.3);
  keyLight.position.set(-2.4, 2.8, 2.6);
  const rimLight = new THREE.DirectionalLight(0xffffff, 1.25);
  rimLight.position.set(2.6, -1.4, -2.0);
  const fillLight = new THREE.DirectionalLight(0xffffff, 0.7);
  fillLight.position.set(2.0, -0.6, 2.6);
  const cameraLight = new THREE.PointLight(0xffffff, 1.1, 9, 1.4);
  scene.add(ambientLight, hemisphereLight, keyLight, rimLight, fillLight, cameraLight);

  const shellMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color(palette.edge) },
      uOpacity: { value: 0.62 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      uniform vec3 uColor;
      uniform float uOpacity;
      void main() {
        float fresnel = pow(
          1.0 - clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0),
          2.8
        );
        gl_FragColor = vec4(uColor, fresnel * uOpacity);
        #include <colorspace_fragment>
      }
    `,
  });
  const shellGeometry = new THREE.SphereGeometry(SPHERE_RADIUS, 56, 40);
  const shellMesh = new THREE.Mesh(shellGeometry, shellMaterial);
  shellMesh.renderOrder = 2;
  scene.add(shellMesh);

  const innerShellMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color(palette.edge),
    transparent: true,
    opacity: 0.035,
    depthWrite: false,
    side: THREE.BackSide,
  });
  const innerShellGeometry = new THREE.SphereGeometry(
    SPHERE_RADIUS * 0.998,
    32,
    24,
  );
  const innerShellMesh = new THREE.Mesh(innerShellGeometry, innerShellMaterial);
  scene.add(innerShellMesh);

  const graticuleGeometry = createGraticuleGeometry();
  const graticuleMaterial = new THREE.LineBasicMaterial({
    color: new THREE.Color(palette.edge),
    transparent: true,
    opacity: 0.11,
    depthWrite: false,
  });
  const graticule = new THREE.LineSegments(graticuleGeometry, graticuleMaterial);
  graticule.renderOrder = 1;
  scene.add(graticule);

  const orbitGeometryOuter = createOrbitRingGeometry(SPHERE_RADIUS * 1.22);
  const orbitGeometryInner = createOrbitRingGeometry(SPHERE_RADIUS * 1.1);
  const orbitMaterial = new THREE.LineBasicMaterial({
    color: new THREE.Color(palette.edge),
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
  const orbitOuter = new THREE.Line(orbitGeometryOuter, orbitMaterial);
  orbitOuter.rotation.set(1.12, 0.32, 0.18);
  const orbitInner = new THREE.Line(orbitGeometryInner, orbitMaterial);
  orbitInner.rotation.set(-0.46, -0.2, 1.04);
  scene.add(orbitOuter, orbitInner);

  // -- Dynamic graph objects --------------------------------------------------

  const nodeGeometry = new THREE.SphereGeometry(1, 20, 14);
  const nodeMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.34,
    metalness: 0.28,
  });
  const selfRingGeometry = new THREE.RingGeometry(1.16, 1.3, 28);
  const selfRingMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const selfRingBaseColor = new THREE.Color(palette.node);
  const selfRingLitColor = new THREE.Color(palette.neighbor);
  const selfRingAccentColor = new THREE.Color(palette.selected);

  const haloTexture = createGlowTexture("halo");
  const ringTexture = createGlowTexture("ring");

  function makeSprite(
    map: THREE.CanvasTexture,
    color: string,
    opacity: number,
    order: number,
  ): THREE.Sprite {
    const material = new THREE.SpriteMaterial({
      map,
      color: new THREE.Color(color),
      transparent: true,
      opacity,
      depthWrite: false,
      depthTest: true,
    });
    const sprite = new THREE.Sprite(material);
    sprite.visible = false;
    sprite.renderOrder = order;
    return sprite;
  }

  const hoverHalo = makeSprite(haloTexture, palette.halo, 0.9, 6);
  const focusHalo = makeSprite(haloTexture, palette.focus, 0.82, 6);
  const focusRing = makeSprite(ringTexture, palette.focus, 0.95, 7);
  const selectionHalo = makeSprite(haloTexture, palette.selected, 0.78, 5);
  const selectionRing = makeSprite(ringTexture, palette.selected, 0.92, 7);
  scene.add(hoverHalo, focusHalo, focusRing, selectionHalo, selectionRing);

  const solidEdgeMaterial = new THREE.LineBasicMaterial({
    color: new THREE.Color(palette.edge),
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  const dashedEdgeMaterial = new THREE.LineBasicMaterial({
    color: new THREE.Color(palette.edge),
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
  });
  const highlightEdgeMaterial = new THREE.LineBasicMaterial({
    color: new THREE.Color(palette.edgeSelected),
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });

  let nodeMesh: THREE.InstancedMesh | null = null;
  let selfRingMesh: THREE.InstancedMesh | null = null;
  let solidEdgeLine: THREE.LineSegments | null = null;
  let dashedEdgeLine: THREE.LineSegments | null = null;
  let highlightEdgeLine: THREE.LineSegments | null = null;
  let solidEdgePositions: Float32Array | null = null;
  let dashedEdgePositions: Float32Array | null = null;
  let highlightEdgePositions: Float32Array | null = null;

  const orderedNodes: GraphNode[] = [];
  const nodeById = new Map<string, GraphNode>();
  const nodeIndexById = new Map<string, number>();
  const unitPositions = new Map<string, THREE.Vector3>();
  const adjacency = new Map<string, Set<string>>();
  const incidentEdges = new Map<string, string[]>();
  const edgesById = new Map<string, GraphEdge>();
  const relationshipEdges = new Map<string, GraphEdge[]>();
  const arcs: ArcRecord[] = [];
  const arcByEdgeId = new Map<string, ArcRecord>();
  const selfRingIndexById = new Map<string, number>();
  let solidEdgeCount = 0;
  let dashedEdgeCount = 0;

  const relatedNodes = new Set<string>();
  const relatedEdges = new Set<string>();
  let emphasisFocusId: string | null = null;
  let emphasisRelationshipId: string | null = null;

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const tmpVector = new THREE.Vector3();
  const tmpQuaternion = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);

  function fitDistance(): number {
    const tangent = Math.tan((FOV_DEGREES * Math.PI) / 360);
    const horizontalNeeded =
      (HORIZONTAL_FIT_MARGIN * SPHERE_RADIUS) / Math.max(0.2, aspect);
    const verticalNeeded = (1.1 * SPHERE_RADIUS) / tangent;
    return clamp(
      Math.max(3.0, horizontalNeeded / tangent, verticalNeeded),
      MIN_DISTANCE,
      MAX_DISTANCE,
    );
  }

  function baseRadiusFor(nodeId: string): number {
    return createNodeBaseRadius(adjacency.get(nodeId)?.size ?? 0);
  }

  function disposeGraphObjects(): void {
    if (nodeMesh) {
      scene.remove(nodeMesh);
      nodeMesh.dispose();
      nodeMesh = null;
    }
    if (selfRingMesh) {
      scene.remove(selfRingMesh);
      selfRingMesh.dispose();
      selfRingMesh = null;
    }
    for (const line of [solidEdgeLine, dashedEdgeLine, highlightEdgeLine]) {
      if (!line) continue;
      scene.remove(line);
      line.geometry.dispose();
    }
    solidEdgeLine = null;
    dashedEdgeLine = null;
    highlightEdgeLine = null;
    solidEdgePositions = null;
    dashedEdgePositions = null;
    highlightEdgePositions = null;
  }

  function buildGraphObjects(): void {
    disposeGraphObjects();
    orderedNodes.length = 0;
    nodeById.clear();
    nodeIndexById.clear();
    unitPositions.clear();
    adjacency.clear();
    incidentEdges.clear();
    edgesById.clear();
    relationshipEdges.clear();
    arcs.length = 0;
    arcByEdgeId.clear();
    selfRingIndexById.clear();
    solidEdgeCount = 0;
    dashedEdgeCount = 0;
    relatedNodes.clear();
    relatedEdges.clear();
    emphasisFocusId = null;
    emphasisRelationshipId = null;

    const eligible = new Map<string, GraphNode>();
    for (const node of data.nodes) eligible.set(node.id, node);

    const seenOrder = new Set<string>();
    for (const id of data.order) {
      const node = eligible.get(id);
      const point = data.positions[id];
      if (!node || !point || seenOrder.has(id)) continue;
      const normalized = normalizeSphere3DPoint(point);
      if (!normalized) continue;
      seenOrder.add(id);
      orderedNodes.push(node);
      nodeById.set(id, node);
      unitPositions.set(id, new THREE.Vector3(normalized.x, normalized.y, normalized.z));
      adjacency.set(id, new Set());
      incidentEdges.set(id, []);
    }
    for (const node of data.nodes) {
      if (seenOrder.has(node.id)) continue;
      const point = data.positions[node.id];
      const normalized = point ? normalizeSphere3DPoint(point) : null;
      if (!normalized) continue;
      seenOrder.add(node.id);
      orderedNodes.push(node);
      nodeById.set(node.id, node);
      unitPositions.set(node.id, new THREE.Vector3(normalized.x, normalized.y, normalized.z));
      adjacency.set(node.id, new Set());
      incidentEdges.set(node.id, []);
    }
    orderedNodes.forEach((node, index) => nodeIndexById.set(node.id, index));

    const eligibleEdges: GraphEdge[] = [];
    for (const edge of data.edges) {
      if (!unitPositions.has(edge.source) || !unitPositions.has(edge.target)) {
        continue;
      }
      if (edge.source === edge.target) continue;
      eligibleEdges.push(edge);
      edgesById.set(edge.id, edge);
      adjacency.get(edge.source)?.add(edge.target);
      adjacency.get(edge.target)?.add(edge.source);
      incidentEdges.get(edge.source)?.push(edge.id);
      incidentEdges.get(edge.target)?.push(edge.id);
      const list = relationshipEdges.get(edge.relationshipId) ?? [];
      list.push(edge);
      relationshipEdges.set(edge.relationshipId, list);
    }

    // Node instanced mesh.
    const nodeCount = orderedNodes.length;
    nodeMesh = new THREE.InstancedMesh(nodeGeometry, nodeMaterial, Math.max(1, nodeCount));
    nodeMesh.count = nodeCount;
    nodeMesh.frustumCulled = false;
    nodeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    nodeMesh.renderOrder = 3;
    scene.add(nodeMesh);

    // Self-observation ring instanced mesh (level of detail: dense graphs skip
    // per-node rings so the globe keeps clean readability).
    const selfNodes =
      orderedNodes.length <= 400
        ? orderedNodes.filter((node) => node.entityKind === "self-observation")
        : [];
    if (selfNodes.length > 0) {
      selfRingMesh = new THREE.InstancedMesh(
        selfRingGeometry,
        selfRingMaterial,
        selfNodes.length,
      );
      selfRingMesh.frustumCulled = false;
      selfRingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      selfRingMesh.renderOrder = 4;
    }
    selfNodes.forEach((node, index) => {
      selfRingIndexById.set(node.id, index);
      selfRingMesh?.setColorAt(index, selfRingBaseColor);
    });
    if (selfRingMesh?.instanceColor) {
      selfRingMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      selfRingMesh.instanceColor.needsUpdate = true;
      scene.add(selfRingMesh);
    }

    // Relationship arc batches (solid connections / dashed self-strings).
    for (const edge of eligibleEdges) {
      if (edge.relationshipKind === "self-string") dashedEdgeCount += 1;
      else solidEdgeCount += 1;
    }
    solidEdgePositions = new Float32Array(Math.max(1, solidEdgeCount) * FLOATS_PER_EDGE);
    dashedEdgePositions = new Float32Array(Math.max(1, dashedEdgeCount) * FLOATS_PER_EDGE);
    let solidCursor = 0;
    let dashedCursor = 0;
    for (const edge of eligibleEdges) {
      const dashed = edge.relationshipKind === "self-string";
      const floatOffset = dashed ? dashedCursor * FLOATS_PER_EDGE : solidCursor * FLOATS_PER_EDGE;
      const record: ArcRecord = {
        edge,
        batch: dashed ? "dashed" : "solid",
        offset: floatOffset,
      };
      arcs.push(record);
      arcByEdgeId.set(edge.id, record);
      writeArc(
        dashed ? dashedEdgePositions : solidEdgePositions,
        floatOffset,
        unitPositions.get(edge.source) as THREE.Vector3,
        unitPositions.get(edge.target) as THREE.Vector3,
        dashed,
      );
      if (dashed) dashedCursor += 1;
      else solidCursor += 1;
    }

    if (solidEdgeCount > 0) {
      const solidGeometry = new THREE.BufferGeometry();
      const attribute = new THREE.BufferAttribute(solidEdgePositions, 3);
      attribute.setUsage(THREE.DynamicDrawUsage);
      solidGeometry.setAttribute("position", attribute);
      solidGeometry.setDrawRange(0, solidEdgeCount * VERTS_PER_EDGE);
      solidEdgeLine = new THREE.LineSegments(solidGeometry, solidEdgeMaterial);
      solidEdgeLine.frustumCulled = false;
      scene.add(solidEdgeLine);
    }
    if (dashedEdgeCount > 0) {
      const dashedGeometry = new THREE.BufferGeometry();
      const attribute = new THREE.BufferAttribute(dashedEdgePositions, 3);
      attribute.setUsage(THREE.DynamicDrawUsage);
      dashedGeometry.setAttribute("position", attribute);
      dashedGeometry.setDrawRange(0, dashedEdgeCount * VERTS_PER_EDGE);
      dashedEdgeLine = new THREE.LineSegments(dashedGeometry, dashedEdgeMaterial);
      dashedEdgeLine.frustumCulled = false;
      scene.add(dashedEdgeLine);
    }

    highlightEdgePositions = new Float32Array(
      MAX_HIGHLIGHT_EDGES * FLOATS_PER_EDGE,
    );
    const highlightGeometry = new THREE.BufferGeometry();
    const highlightAttribute = new THREE.BufferAttribute(
      highlightEdgePositions,
      3,
    );
    highlightAttribute.setUsage(THREE.DynamicDrawUsage);
    highlightGeometry.setAttribute("position", highlightAttribute);
    highlightGeometry.setDrawRange(0, 0);
    highlightEdgeLine = new THREE.LineSegments(
      highlightGeometry,
      highlightEdgeMaterial,
    );
    highlightEdgeLine.frustumCulled = false;
    highlightEdgeLine.renderOrder = 5;
    scene.add(highlightEdgeLine);

    if (hoveredNodeId && !nodeById.has(hoveredNodeId)) hoveredNodeId = null;
    if (focusedNodeId && !nodeById.has(focusedNodeId)) focusedNodeId = null;
    if (draggingNodeId && !nodeById.has(draggingNodeId)) draggingNodeId = null;
    if (selection?.type === "node" && !nodeById.has(selection.entityId)) {
      selection = null;
    }
    refreshEmphasis();
  }

  // -- Node transforms / styling ---------------------------------------------

  function nodeStateScale(nodeId: string): number {
    const nodeFocused = focusedNodeId === nodeId;
    const nodeHovered = hoveredNodeId === nodeId && draggingNodeId === null;
    const nodeDragging = draggingNodeId === nodeId;
    const nodeSelected =
      selection?.type === "node" && selection.entityId === nodeId;
    if (nodeDragging) return 1.16;
    if (nodeHovered) return 1.22;
    if (nodeFocused) return 1.28;
    if (nodeSelected) return 1.38;
    if (relatedNodes.has(nodeId)) return 1.08;
    return 1;
  }

  function nodeInstanceColor(nodeId: string, out: THREE.Color): THREE.Color {
    const isFocus = focusedNodeId === nodeId;
    const isHover = hoveredNodeId === nodeId;
    const isSelected =
      selection?.type === "node" && selection.entityId === nodeId;
    const isEmphasizing = emphasisFocusId !== null || emphasisRelationshipId !== null;
    if (isHover || isSelected) return out.set(palette.litMid);
    if (isFocus) return out.set(palette.litLight);
    if (relatedNodes.has(nodeId)) return out.set(palette.neighbor);
    if (isEmphasizing) return out.set(palette.sphereDeep);
    return out.set(palette.sphereMid);
  }

  function writeNodeInstance(index: number): void {
    if (!nodeMesh) return;
    const node = orderedNodes[index];
    if (!node) return;
    const unit = unitPositions.get(node.id);
    if (!unit) return;
    const scale = baseRadiusFor(node.id) * nodeStateScale(node.id);
    dummy.position.copy(unit).multiplyScalar(SPHERE_RADIUS);
    dummy.quaternion.identity();
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    nodeMesh.setMatrixAt(index, dummy.matrix);
    nodeMesh.setColorAt(index, nodeInstanceColor(node.id, tmpColor));

    const ringIndex = selfRingIndexById.get(node.id);
    if (ringIndex !== undefined && selfRingMesh) {
      tmpQuaternion.setFromUnitVectors(zAxis, unit);
      dummy.position.copy(unit).multiplyScalar(SPHERE_RADIUS + 0.0025);
      dummy.quaternion.copy(tmpQuaternion);
      const ringScale = scale * 1.56;
      dummy.scale.setScalar(ringScale);
      dummy.updateMatrix();
      selfRingMesh.setMatrixAt(ringIndex, dummy.matrix);
      const ringColor =
        hoveredNodeId === node.id ||
        focusedNodeId === node.id ||
        (selection?.type === "node" && selection.entityId === node.id)
          ? selfRingAccentColor
          : relatedNodes.has(node.id)
            ? selfRingLitColor
            : selfRingBaseColor;
      selfRingMesh.setColorAt(ringIndex, ringColor);
    }
  }

  function updateSprites(): void {
    const place = (
      sprite: THREE.Sprite,
      nodeId: string | null,
      haloScale: number,
      ringScale?: number,
      ringSprite?: THREE.Sprite,
    ) => {
      const unit = nodeId ? unitPositions.get(nodeId) : null;
      if (!nodeId || !unit) {
        sprite.visible = false;
        if (ringSprite) ringSprite.visible = false;
        return;
      }
      const radius = baseRadiusFor(nodeId);
      const scale = nodeStateScale(nodeId);
      const world = tmpVector.copy(unit).multiplyScalar(SPHERE_RADIUS + radius * 0.35);
      sprite.visible = true;
      sprite.position.copy(world);
      sprite.material.opacity =
        sprite === hoverHalo ? 0.92 : 0.82;
      const haloSize = radius * scale * haloScale;
      sprite.scale.set(haloSize, haloSize, 1);
      if (ringSprite && ringScale !== undefined) {
        ringSprite.visible = true;
        ringSprite.position.copy(world);
        const ringSize = radius * scale * ringScale;
        ringSprite.scale.set(ringSize, ringSize, 1);
      }
    };

    const selectedNodeId =
      selection?.type === "node" && nodeById.has(selection.entityId)
        ? selection.entityId
        : null;
    place(
      hoverHalo,
      hoveredNodeId && draggingNodeId === null ? hoveredNodeId : null,
      7.2,
    );
    place(selectionHalo, selectedNodeId, 7.4, 5.4, selectionRing);
    const showFocus =
      focusedNodeId && focusedNodeId !== hoveredNodeId ? focusedNodeId : null;
    place(focusHalo, showFocus, 7.0, 5.2, focusRing);
  }

  function updateAllNodes(): void {
    if (!nodeMesh) return;
    for (let index = 0; index < orderedNodes.length; index += 1) {
      writeNodeInstance(index);
    }
    nodeMesh.instanceMatrix.needsUpdate = true;
    if (nodeMesh.instanceColor) nodeMesh.instanceColor.needsUpdate = true;
    if (selfRingMesh) {
      selfRingMesh.instanceMatrix.needsUpdate = true;
      if (selfRingMesh.instanceColor) selfRingMesh.instanceColor.needsUpdate = true;
    }
    updateSprites();
  }

  // -- Emphasis (hover / keyboard focus / selection) --------------------------

  function refreshEmphasis(): void {
    relatedNodes.clear();
    relatedEdges.clear();
    emphasisFocusId = null;
    emphasisRelationshipId = null;

    const focusId =
      hoveredNodeId && nodeById.has(hoveredNodeId)
        ? hoveredNodeId
        : focusedNodeId && nodeById.has(focusedNodeId)
          ? focusedNodeId
          : null;
    const activeSelectionId =
      selection?.type === "node" && nodeById.has(selection.entityId)
        ? selection.entityId
        : null;
    const relationshipId =
      selection?.type === "edge" &&
      relationshipEdges.has(selection.relationshipId)
        ? selection.relationshipId
        : null;

    if (focusId) {
      emphasisFocusId = focusId;
      relatedNodes.add(focusId);
      for (const neighbour of adjacency.get(focusId) ?? []) {
        relatedNodes.add(neighbour);
      }
      for (const edgeId of incidentEdges.get(focusId) ?? []) {
        relatedEdges.add(edgeId);
      }
    } else if (activeSelectionId) {
      emphasisFocusId = activeSelectionId;
      relatedNodes.add(activeSelectionId);
      for (const neighbour of adjacency.get(activeSelectionId) ?? []) {
        relatedNodes.add(neighbour);
      }
      for (const edgeId of incidentEdges.get(activeSelectionId) ?? []) {
        relatedEdges.add(edgeId);
      }
    } else if (relationshipId) {
      emphasisRelationshipId = relationshipId;
      for (const edge of relationshipEdges.get(relationshipId) ?? []) {
        relatedEdges.add(edge.id);
        relatedNodes.add(edge.source);
        relatedNodes.add(edge.target);
      }
    }

    rebuildHighlightGeometry();
    updateAllNodes();
    scheduleRender();
  }

  function rebuildHighlightGeometry(): void {
    if (!highlightEdgeLine || !highlightEdgePositions) return;
    const geometry = highlightEdgeLine.geometry;
    let count = 0;
    for (const edgeId of relatedEdges) {
      if (count >= MAX_HIGHLIGHT_EDGES) break;
      const edge = edgesById.get(edgeId);
      if (!edge) continue;
      const source = unitPositions.get(edge.source);
      const targetPoint = unitPositions.get(edge.target);
      if (!source || !targetPoint) continue;
      writeArc(
        highlightEdgePositions,
        count * FLOATS_PER_EDGE,
        source,
        targetPoint,
        edge.relationshipKind === "self-string",
      );
      count += 1;
    }
    const attribute = geometry.getAttribute("position") as THREE.BufferAttribute;
    attribute.needsUpdate = true;
    geometry.setDrawRange(0, count * VERTS_PER_EDGE);
  }

  // -- Camera -----------------------------------------------------------------

  function updateCameraTransform(): void {
    const cosPitch = Math.cos(view.pitch);
    const sinPitch = Math.sin(view.pitch);
    const sinYaw = Math.sin(view.yaw);
    const cosYaw = Math.cos(view.yaw);
    camera.position.set(
      view.distance * cosPitch * sinYaw,
      view.distance * sinPitch,
      view.distance * cosPitch * cosYaw,
    );
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    cameraLight.position.copy(camera.position);
  }

  function zoomPercent(): number {
    return Math.round((fitDistance() / view.distance) * 100);
  }

  function notifyViewChange(): void {
    const percent = zoomPercent();
    if (percent === lastZoomPercent) return;
    lastZoomPercent = percent;
    callbacks.onViewChange?.({ zoomPercent: percent });
  }

  function setTargetDistance(next: number): void {
    userAdjustedZoom = true;
    target.distance = clamp(next, MIN_DISTANCE, MAX_DISTANCE);
    scheduleRender();
  }

  function fit(): void {
    userAdjustedZoom = false;
    target.distance = fitDistance();
    scheduleRender();
  }

  function resetOrientation(): void {
    target.yaw = DEFAULT_YAW;
    target.pitch = DEFAULT_PITCH;
    target.distance = fitDistance();
    userAdjustedZoom = false;
    scheduleRender();
  }

  function zoomBy(factor: number): void {
    setTargetDistance(target.distance / factor);
  }

  // -- Screen projection & picking --------------------------------------------

  function projectUnit(unit: THREE.Vector3): {
    x: number;
    y: number;
    z: number;
    visible: boolean;
    front: boolean;
  } {
    const world = tmpVector.copy(unit).multiplyScalar(SPHERE_RADIUS);
    const front = isFrontFacing(world, camera);
    const projected = world.clone().project(camera);
    return {
      x: (projected.x * 0.5 + 0.5) * width,
      y: (-projected.y * 0.5 + 0.5) * height,
      z: projected.z,
      visible: projected.z >= -1 && projected.z <= 1,
      front,
    };
  }

  function nodeScreenPosition(
    nodeId: string,
  ): { x: number; y: number; front: boolean; visible: boolean } | null {
    const unit = unitPositions.get(nodeId);
    if (!unit) return null;
    const projected = projectUnit(unit);
    return {
      x: projected.x,
      y: projected.y,
      front: projected.front,
      visible: projected.visible,
    };
  }

  const pickVector = new THREE.Vector3();

  function pickNode(clientX: number, clientY: number): GraphNode | null {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    const focal =
      height / (2 * Math.tan((FOV_DEGREES * Math.PI) / 360));
    let bestNode: GraphNode | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    let bestDepth = Number.POSITIVE_INFINITY;
    for (let index = 0; index < orderedNodes.length; index += 1) {
      const node = orderedNodes[index];
      const unit = unitPositions.get(node.id);
      if (!unit) continue;
      const ux = unit.x;
      const uy = unit.y;
      const uz = unit.z;
      const wx = ux * SPHERE_RADIUS;
      const wy = uy * SPHERE_RADIUS;
      const wz = uz * SPHERE_RADIUS;
      const facing = ux * (cx - wx) + uy * (cy - wy) + uz * (cz - wz);
      if (facing <= 0.01) continue;
      pickVector.set(wx, wy, wz).project(camera);
      if (pickVector.z < -1 || pickVector.z > 1) continue;
      const sx = (pickVector.x * 0.5 + 0.5) * width;
      const sy = (-pickVector.y * 0.5 + 0.5) * height;
      const distance = Math.hypot(sx - px, sy - py);
      const radiusPx = Math.max(
        8,
        ((baseRadiusFor(node.id) * nodeStateScale(node.id)) / view.distance) *
          focal,
      );
      const threshold = Math.max(PICK_RADIUS_PX, radiusPx + 6);
      if (distance > threshold) continue;
      const cameraDistance = Math.hypot(cx - wx, cy - wy, cz - wz);
      if (
        distance < bestDistance - 2 ||
        (Math.abs(distance - bestDistance) <= 2 && cameraDistance < bestDepth)
      ) {
        bestDistance = distance;
        bestDepth = cameraDistance;
        bestNode = node;
      }
    }
    return bestNode;
  }

  function pointerRayUnit(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, camera);
    const ray = raycaster.ray;
    // Closest point on the ray to the origin projected onto the sphere.
    const originToRay = ray.origin.clone().lengthSq();
    const along = ray.direction.dot(ray.origin.clone().multiplyScalar(-1));
    const closest = ray.origin
      .clone()
      .addScaledVector(ray.direction, along);
    const distanceSq = closest.lengthSq();
    if (distanceSq > SPHERE_RADIUS * SPHERE_RADIUS && originToRay > 0) {
      const normalized = closest.clone().normalize();
      return normalized.lengthSq() > 0 ? normalized : null;
    }
    const halfChord = Math.sqrt(
      Math.max(0, SPHERE_RADIUS * SPHERE_RADIUS - distanceSq),
    );
    const hitNear = ray.origin
      .clone()
      .addScaledVector(ray.direction, along - halfChord);
    const normalized = hitNear.normalize();
    return normalized.lengthSq() > 0 ? normalized : null;
  }

  // -- Anchors ----------------------------------------------------------------

  const labelWidthEstimate = 230;

  function makeAnchor(
    nodeId: string | null,
  ): Sphere3DAnchor | null {
    if (!nodeId || !nodeById.has(nodeId)) return null;
    const unit = unitPositions.get(nodeId);
    if (!unit) return null;
    const projected = projectUnit(unit);
    return {
      nodeId,
      x: projected.x,
      y: projected.y,
      visible: projected.visible && projected.front,
      flip: projected.x > width - labelWidthEstimate,
    };
  }

  function emitAnchors(): void {
    const selectedNodeId =
      selection?.type === "node" && nodeById.has(selection.entityId)
        ? selection.entityId
        : null;
    const hoverId =
      hoveredNodeId && draggingNodeId === null ? hoveredNodeId : null;
    callbacks.onAnchors({
      hover: makeAnchor(hoverId),
      selected:
        selectedNodeId && selectedNodeId !== hoverId
          ? makeAnchor(selectedNodeId)
          : null,
      focused:
        focusedNodeId && focusedNodeId !== hoverId
          ? makeAnchor(focusedNodeId)
          : null,
    });
  }

  // -- Rendering (on demand) --------------------------------------------------

  function renderNow(loopFrame: boolean): void {
    if (!mounted) return;
    updateCameraTransform();
    renderer.render(scene, camera);
    if (!firstRenderDone) {
      firstRenderDone = true;
      callbacks.onFirstRender?.();
    }
    if (loopFrame) {
      const now = performance.now();
      frameStamps.push(now);
      if (frameStamps.length > 180) frameStamps = frameStamps.slice(-180);
    }
    notifyViewChange();
    emitAnchors();
  }

  function scheduleRender(): void {
    if (rafId || !mounted) return;
    rafId = window.requestAnimationFrame(tick);
  }

  let lastTickAt = 0;

  function tick(now: number): void {
    rafId = 0;
    if (!mounted) return;
    const elapsed = lastTickAt > 0 ? Math.min(80, Math.max(1, now - lastTickAt)) : 16;
    lastTickAt = now;
    // Frame-rate independent exponential approach: smooth on fast displays,
    // still settles in a bounded time on slow/software renderers.
    const smoothing = reducedMotion ? 1 : 1 - Math.exp(-elapsed / 52);
    view.yaw += (target.yaw - view.yaw) * smoothing;
    view.pitch += (target.pitch - view.pitch) * smoothing;
    view.distance += (target.distance - view.distance) * smoothing;
    const settling =
      Math.abs(target.yaw - view.yaw) > 0.0004 ||
      Math.abs(target.pitch - view.pitch) > 0.0004 ||
      Math.abs(target.distance - view.distance) > 0.0008;
    if (!settling) {
      view.yaw = target.yaw;
      view.pitch = target.pitch;
      view.distance = target.distance;
      lastTickAt = 0;
    }
    renderNow(true);
    if (settling) scheduleRender();
  }

  // -- Node drag geometry -----------------------------------------------------

  function refreshEdgeGeometryFor(nodeId: string): void {
    for (const edgeId of incidentEdges.get(nodeId) ?? []) {
      const record = arcByEdgeId.get(edgeId);
      const edge = record?.edge;
      if (!record || !edge) continue;
      const source = unitPositions.get(edge.source);
      const targetPoint = unitPositions.get(edge.target);
      if (!source || !targetPoint) continue;
      const dashed = record.batch === "dashed";
      const positions = dashed ? dashedEdgePositions : solidEdgePositions;
      if (!positions) continue;
      writeArc(positions, record.offset, source, targetPoint, dashed);
      const line = dashed ? dashedEdgeLine : solidEdgeLine;
      const attribute = line?.geometry.getAttribute(
        "position",
      ) as THREE.BufferAttribute | undefined;
      if (attribute) attribute.needsUpdate = true;
    }
    rebuildHighlightGeometry();
  }

  function applyNodeDrag(nodeId: string, unitPoint: THREE.Vector3): void {
    const previous = unitPositions.get(nodeId);
    if (!previous) return;
    previous.copy(unitPoint);
    const index = nodeIndexById.get(nodeId);
    if (index !== undefined) writeNodeInstance(index);
    if (nodeMesh) {
      nodeMesh.instanceMatrix.needsUpdate = true;
      if (nodeMesh.instanceColor) nodeMesh.instanceColor.needsUpdate = true;
    }
    if (selfRingMesh) {
      selfRingMesh.instanceMatrix.needsUpdate = true;
      if (selfRingMesh.instanceColor) selfRingMesh.instanceColor.needsUpdate = true;
    }
    refreshEdgeGeometryFor(nodeId);
    updateSprites();
    scheduleRender();
  }

  // -- Pointer interaction ----------------------------------------------------

  let hoverPointer: { x: number; y: number } | null = null;

  function setHoveredNode(node: GraphNode | null): void {
    const nextId = node?.id ?? null;
    if (nextId === hoveredNodeId) return;
    hoveredNodeId = nextId;
    if (hoveredNodeId === null) {
      canvas.style.cursor = mode === "orbit" || mode === "pinch" ? "grabbing" : "grab";
    } else if (mode !== "node-drag" && mode !== "orbit") {
      canvas.style.cursor = "pointer";
    }
    refreshEmphasis();
    callbacks.onHoverNode(node);
  }

  function runHoverPick(): void {
    hoverRafId = 0;
    if (!pendingHover || mode !== "idle") return;
    const node = pickNode(pendingHover.x, pendingHover.y);
    setHoveredNode(node);
  }

  function scheduleHoverPick(x: number, y: number): void {
    pendingHover = { x, y };
    if (!hoverRafId) {
      hoverRafId = window.requestAnimationFrame(runHoverPick);
    }
  }

  function updatePinchDistance(): void {
    const values = [...pointers.values()];
    if (values.length < 2) return;
    const distance = Math.hypot(
      values[0].x - values[1].x,
      values[0].y - values[1].y,
    );
    if (pinchStartDistance <= 0 || distance <= 0) return;
    const ratio = pinchStartDistance / distance;
    target.distance = clamp(
      pinchStartCameraDistance * ratio,
      MIN_DISTANCE,
      MAX_DISTANCE,
    );
    userAdjustedZoom = true;
    scheduleRender();
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic events may not support pointer capture.
    }
    if (pointers.size === 1) {
      primaryPointerId = event.pointerId;
      downPoint = { x: event.clientX, y: event.clientY };
      lastOrbitPoint = { x: event.clientX, y: event.clientY };
      orbitMoved = false;
      const hit = pickNode(event.clientX, event.clientY);
      if (hit) {
        mode = "node-pending";
        pendingNodeId = hit.id;
        setHoveredNode(hit);
      } else {
        mode = "orbit";
        pendingNodeId = null;
        setHoveredNode(null);
        canvas.style.cursor = "grabbing";
      }
    } else if (pointers.size === 2) {
      // Second finger: pinch takes over; cancel any pending node gesture.
      if (mode === "node-pending") {
        pendingNodeId = null;
      }
      if (mode === "node-drag") {
        draggingNodeId = null;
        hoveredNodeId = null;
        callbacks.onHoverNode(null);
        refreshEmphasis();
      }
      mode = "pinch";
      const values = [...pointers.values()];
      pinchStartDistance = Math.hypot(
        values[0].x - values[1].x,
        values[0].y - values[1].y,
      );
      pinchStartCameraDistance = target.distance;
      canvas.style.cursor = "grabbing";
    }
  }

  function onPointerMove(event: PointerEvent): void {
    const record = pointers.get(event.pointerId);
    if (record) {
      record.x = event.clientX;
      record.y = event.clientY;
    }
    hoverPointer = { x: event.clientX, y: event.clientY };

    if (mode === "pinch") {
      updatePinchDistance();
      return;
    }

    if (mode === "node-pending" && pendingNodeId && downPoint) {
      const moved = Math.hypot(
        event.clientX - downPoint.x,
        event.clientY - downPoint.y,
      );
      if (moved > DRAG_THRESHOLD_PX) {
        mode = "node-drag";
        draggingNodeId = pendingNodeId;
        dragPointerId = event.pointerId;
        canvas.style.cursor = "grabbing";
        hoveredNodeId = null;
        callbacks.onHoverNode(null);
        refreshEmphasis();
      }
    }

    if (mode === "node-drag" && draggingNodeId && dragPointerId === event.pointerId) {
      const unit = pointerRayUnit(event.clientX, event.clientY);
      if (unit) {
        applyNodeDrag(draggingNodeId, unit);
      }
      return;
    }

    if (mode === "orbit" && primaryPointerId === event.pointerId && lastOrbitPoint) {
      const dx = event.clientX - lastOrbitPoint.x;
      const dy = event.clientY - lastOrbitPoint.y;
      if (
        downPoint &&
        Math.hypot(event.clientX - downPoint.x, event.clientY - downPoint.y) >
          DRAG_THRESHOLD_PX
      ) {
        orbitMoved = true;
      }
      lastOrbitPoint = { x: event.clientX, y: event.clientY };
      target.yaw -= dx * 0.0055;
      target.pitch = clamp(target.pitch + dy * 0.0048, -PITCH_LIMIT, PITCH_LIMIT);
      scheduleRender();
      return;
    }

    if (mode === "idle" && event.pointerType !== "touch") {
      scheduleHoverPick(event.clientX, event.clientY);
    }
  }

  function finishPointer(event: PointerEvent): void {
    const hadPointer = pointers.has(event.pointerId);
    pointers.delete(event.pointerId);
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore when capture was never acquired.
    }

    if (mode === "pinch") {
      if (pointers.size === 0) {
        mode = "idle";
        primaryPointerId = null;
        canvas.style.cursor = "grab";
      } else if (pointers.size === 1) {
        const remaining = [...pointers.entries()][0];
        primaryPointerId = remaining[0];
        lastOrbitPoint = { x: remaining[1].x, y: remaining[1].y };
        downPoint = { ...lastOrbitPoint };
        mode = "orbit";
      }
      return;
    }

    if (mode === "node-drag" && draggingNodeId) {
      const nodeId = draggingNodeId;
      const unit = unitPositions.get(nodeId);
      draggingNodeId = null;
      dragPointerId = null;
      mode = "idle";
      primaryPointerId = null;
      downPoint = null;
      canvas.style.cursor = "grab";
      if (unit) {
        const point = normalizeSphere3DPoint({
          x: unit.x,
          y: unit.y,
          z: unit.z,
        });
        refreshEmphasis();
        if (point) callbacks.onDragNode(nodeId, point);
      }
      if (hadPointer && event.type === "pointerup" && hoverPointer) {
        scheduleHoverPick(hoverPointer.x, hoverPointer.y);
      }
      return;
    }

    if (mode === "node-pending" && pendingNodeId) {
      const node = nodeById.get(pendingNodeId) ?? null;
      pendingNodeId = null;
      mode = "idle";
      primaryPointerId = null;
      downPoint = null;
      if (event.type === "pointerup" && node) {
        callbacks.onSelectNode(node);
      }
      canvas.style.cursor = "pointer";
      return;
    }

    if (mode === "orbit") {
      const wasClick = !orbitMoved && event.type === "pointerup";
      mode = "idle";
      primaryPointerId = null;
      downPoint = null;
      lastOrbitPoint = null;
      canvas.style.cursor = "grab";
      if (wasClick) {
        setHoveredNode(null);
        callbacks.onSelectNode(null);
      } else if (pointers.size === 0 && event.pointerType !== "touch" && hoverPointer) {
        scheduleHoverPick(hoverPointer.x, hoverPointer.y);
      }
    }
  }

  function onPointerLeave(): void {
    hoverPointer = null;
    if (mode === "idle") {
      setHoveredNode(null);
    }
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const factor = Math.exp(clamp(event.deltaY, -240, 240) * 0.0014);
    setTargetDistance(target.distance * factor);
  }

  function onDoubleClick(event: MouseEvent): void {
    const node = pickNode(event.clientX, event.clientY);
    if (!node) return;
    event.preventDefault();
    callbacks.onOpenNode?.(node);
  }

  function onContextLost(event: Event): void {
    event.preventDefault();
    cancelAnimationFrame(rafId);
    rafId = 0;
    callbacks.onContextLost?.("Graphics context lost");
  }

  function onKeyDown(event: KeyboardEvent): void {
    // Keyboard model is handled by the React wrapper; the engine only exposes
    // state setters. This listener prevents the browser's default arrow-key
    // scroll while the canvas wrapper is focused.
    if (event.defaultPrevented) return;
    if (
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight" ||
      event.key === "ArrowUp" ||
      event.key === "ArrowDown"
    ) {
      if (document.activeElement === canvas) event.preventDefault();
    }
  }

  canvas.style.cursor = "grab";
  canvas.style.touchAction = "none";
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", finishPointer);
  canvas.addEventListener("pointercancel", finishPointer);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("dblclick", onDoubleClick);
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("keydown", onKeyDown);

  const resizeObserver =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => handleResize())
      : null;

  function handleResize(): void {
    const rect = containerEl.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    aspect = width / height;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    if (!userAdjustedZoom) {
      target.distance = fitDistance();
      if (!firstRenderDone) view.distance = target.distance;
    }
    if (!rafId) renderNow(false);
    scheduleRender();
  }

  // -- Initial build & palette -------------------------------------------------

  buildGraphObjects();
  view.distance = target.distance = fitDistance();
  handleResize();
  resizeObserver?.observe(containerEl);
  if (typeof window !== "undefined") {
    window.addEventListener("resize", handleResize);
  }
  scheduleRender();

  // -- Public methods ---------------------------------------------------------

  function updateData(next: Sphere3DInputData): void {
    data = next;
    buildGraphObjects();
    scheduleRender();
  }

  function setSelection(next: GraphSelection | null): void {
    if (next === selection) return;
    selection = next;
    refreshEmphasis();
  }

  function setKeyboardFocus(nodeId: string | null): void {
    const next = nodeId && nodeById.has(nodeId) ? nodeId : null;
    if (next === focusedNodeId) return;
    focusedNodeId = next;
    if (next) {
      // Bring the keyboard-focused entity toward the camera so its
      // illumination, label and focus ring are always visible.
      const unit = unitPositions.get(next);
      if (unit) {
        const desiredYaw = Math.atan2(unit.x, unit.z);
        const yawDelta = Math.atan2(
          Math.sin(desiredYaw - view.yaw),
          Math.cos(desiredYaw - view.yaw),
        );
        target.yaw = view.yaw + yawDelta;
        target.pitch = clamp(
          Math.asin(clamp(unit.y, -1, 1)),
          -PITCH_LIMIT,
          PITCH_LIMIT,
        );
      }
    }
    refreshEmphasis();
  }

  function setPalette(next: Sphere3DPalette): void {
    palette = next;
    shellMaterial.uniforms.uColor.value.set(next.edge);
    innerShellMaterial.color.set(next.edge);
    graticuleMaterial.color.set(next.edge);
    orbitMaterial.color.set(next.edge);
    solidEdgeMaterial.color.set(next.edge);
    dashedEdgeMaterial.color.set(next.edge);
    highlightEdgeMaterial.color.set(next.edgeSelected);
    hoverHalo.material.color.set(next.halo);
    focusHalo.material.color.set(next.focus);
    focusRing.material.color.set(next.focus);
    selectionHalo.material.color.set(next.selected);
    selectionRing.material.color.set(next.selected);
    selfRingBaseColor.set(next.node);
    selfRingLitColor.set(next.neighbor);
    selfRingAccentColor.set(next.selected);
    refreshEmphasis();
  }

  function getStats(): Sphere3DStats {
    let averageFrameMs: number | null = null;
    let fps: number | null = null;
    if (frameStamps.length >= 2) {
      const deltas: number[] = [];
      for (let index = 1; index < frameStamps.length; index += 1) {
        const delta = frameStamps[index] - frameStamps[index - 1];
        if (delta > 0 && delta < 250) deltas.push(delta);
      }
      if (deltas.length > 0) {
        averageFrameMs =
          deltas.reduce((total, value) => total + value, 0) / deltas.length;
        fps = averageFrameMs > 0 ? 1000 / averageFrameMs : null;
      }
    }
    return {
      nodes: orderedNodes.length,
      edges: eligibleEdgeCount(),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      sampledFrames: frameStamps.length,
      averageFrameMs,
      fps,
    };
  }

  function highlightSegmentCount(): number {
    if (!highlightEdgeLine) return 0;
    const range = highlightEdgeLine.geometry.drawRange;
    return Math.floor(range.count / VERTS_PER_EDGE);
  }

  function eligibleEdgeCount(): number {
    return solidEdgeCount + dashedEdgeCount;
  }

  function getDebug(): Sphere3DDebug {
    return {
      getNodeScreenPosition: nodeScreenPosition,
      getStats,
      getState: () => ({
        hoveredNodeId,
        selectedNodeId:
          selection?.type === "node" ? selection.entityId : null,
        focusedNodeId,
        draggingNodeId,
        relatedNodeCount: relatedNodes.size,
        relatedEdgeCount: relatedEdges.size,
        highlightSegments: highlightSegmentCount(),
        yaw: view.yaw,
        pitch: view.pitch,
        distance: view.distance,
      }),
      getPalette: () => palette,
      getNodeIds: () => orderedNodes.map((node) => node.id),
      getEdgeCount: eligibleEdgeCount,
      resetFrameSamples: () => {
        frameStamps = [];
      },
    };
  }

  function dispose(): void {
    mounted = false;
    cancelAnimationFrame(rafId);
    cancelAnimationFrame(hoverRafId);
    rafId = 0;
    hoverRafId = 0;
    resizeObserver?.disconnect();
    window.removeEventListener("resize", handleResize);
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", finishPointer);
    canvas.removeEventListener("pointercancel", finishPointer);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("dblclick", onDoubleClick);
    canvas.removeEventListener("webglcontextlost", onContextLost);
    canvas.removeEventListener("keydown", onKeyDown);
    disposeGraphObjects();
    scene.remove(
      shellMesh,
      innerShellMesh,
      graticule,
      orbitOuter,
      orbitInner,
      hoverHalo,
      focusHalo,
      focusRing,
      selectionHalo,
      selectionRing,
    );
    shellGeometry.dispose();
    shellMaterial.dispose();
    innerShellGeometry.dispose();
    innerShellMaterial.dispose();
    graticuleGeometry.dispose();
    graticuleMaterial.dispose();
    orbitGeometryOuter.dispose();
    orbitGeometryInner.dispose();
    orbitMaterial.dispose();
    nodeGeometry.dispose();
    nodeMaterial.dispose();
    selfRingGeometry.dispose();
    selfRingMaterial.dispose();
    haloTexture.dispose();
    ringTexture.dispose();
    for (const sprite of [hoverHalo, focusHalo, focusRing, selectionHalo, selectionRing]) {
      sprite.material.dispose();
    }
    solidEdgeMaterial.dispose();
    dashedEdgeMaterial.dispose();
    highlightEdgeMaterial.dispose();
    renderer.dispose();
  }

  return {
    updateData,
    setSelection,
    setKeyboardFocus,
    setPalette,
    fit,
    resetOrientation,
    zoomBy,
    getDebug,
    dispose,
  };
}

