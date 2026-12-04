import {
  checkPairRelation,
  distSq,
  evaluateMovement,
  type EffectiveLayers,
} from './engine.js';
import { makeRational } from './rational.js';
import { solveMovement } from './solver.js';
import {
  GEAR_KINDS,
  GEAR_SPECS,
  PLATE_HEIGHT,
  PLATE_WIDTH,
  type DailyPuzzle,
  type GearKind,
  type GridRadius,
  type JewelBearing,
  type LayerSpec,
  type Placements,
  type Plane,
  type ToothCount,
  type TrayStock,
} from './types.js';

const EPOCH_UTC_MS = Date.UTC(2026, 10, 1); // 2026-11-01 -> Puzzle #1

const CALIBER_PREFIXES = [
  'Geneva',
  'Breguet',
  'Vallee',
  'Bienne',
  'Glashutte',
  'Neuchatel',
  'Le Locle',
  'Chrono',
] as const;

const ALLOWED_TARGET_RPMS = new Set([30, 40, 60, 90, 120, 180]);

const EXACT_OFFSETS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  2: [
    [2, 0],
    [-2, 0],
    [0, 2],
    [0, -2],
  ],
  3: [
    [3, 0],
    [-3, 0],
    [0, 3],
    [0, -3],
  ],
  4: [
    [4, 0],
    [-4, 0],
    [0, 4],
    [0, -4],
  ],
  5: [
    [5, 0],
    [-5, 0],
    [0, 5],
    [0, -5],
    [3, 4],
    [3, -4],
    [-3, 4],
    [-3, -4],
    [4, 3],
    [4, -3],
    [-4, 3],
    [-4, -3],
  ],
  6: [
    [6, 0],
    [-6, 0],
    [0, 6],
    [0, -6],
  ],
};

export function hashString32(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getUtcDateKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPrevUtcDateKey(dateKey: string, daysBack: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - daysBack));
  return getUtcDateKey(dt);
}

export function getPuzzleNumber(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const ms = Date.UTC(y, m - 1, d);
  return Math.max(1, Math.floor((ms - EPOCH_UTC_MS) / 86400000) + 1);
}

function shuffleInPlace<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function inPlateBounds(x: number, y: number, outerRadius: number): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (outerRadius >= 3) {
    return x >= 2 && x <= PLATE_WIDTH - 2 && y >= 2 && y <= PLATE_HEIGHT - 2;
  }
  return x >= 1 && x <= PLATE_WIDTH - 1 && y >= 1 && y <= PLATE_HEIGHT - 1;
}

interface PlacedNode {
  id: string;
  x: number;
  y: number;
  role: 'drive' | 'target' | 'open';
  layers: EffectiveLayers;
  kind?: GearKind;
}

function fitsWithoutConflict(
  nodes: readonly PlacedNode[],
  x: number,
  y: number,
  layers: EffectiveLayers
): boolean {
  if (!inPlateBounds(x, y, layers.outerRadius)) return false;
  for (const n of nodes) {
    if (n.x === x && n.y === y) return false;
    const d2 = distSq({ x, y }, n);
    if (d2 < 4) return false;
    const rel = checkPairRelation({ x, y }, layers, n, n.layers);
    if (rel.conflict) return false;
  }
  return true;
}

function layersForFixed(plane: Plane, teeth: ToothCount): EffectiveLayers {
  const radius = (teeth / 12) as GridRadius;
  const spec: LayerSpec = { teeth, radius };
  return {
    lower: plane === 'lower' ? spec : null,
    upper: plane === 'upper' ? spec : null,
    outerRadius: radius,
  };
}

function layersForKind(kind: GearKind): EffectiveLayers {
  const s = GEAR_SPECS[kind];
  return {
    lower: s.lower,
    upper: s.upper,
    outerRadius: s.outerRadius,
  };
}

interface DriveTemplate {
  readonly plane: Plane;
  readonly teeth: ToothCount;
}

const DRIVE_TEMPLATES: readonly DriveTemplate[] = [
  { plane: 'lower', teeth: 24 },
  { plane: 'upper', teeth: 24 },
  { plane: 'lower', teeth: 36 },
  { plane: 'upper', teeth: 36 },
];

interface TargetSpecCandidate {
  readonly plane: Plane;
  readonly teeth: ToothCount;
}

function buildTargetCandidatesForPlane(plane: Plane): TargetSpecCandidate[] {
  return [
    { plane, teeth: 24 },
    { plane, teeth: 12 },
    { plane, teeth: 36 },
  ];
}

function trySynthesizeMovement(
  seedStr: string,
  dateKey: string,
  mode: 'daily' | 'practice',
  puzzleNumber: number,
  attempt: number
): DailyPuzzle | null {
  const rng = mulberry32(hashString32(`${seedStr}:try:${attempt}`));

  const driveTpl = DRIVE_TEMPLATES[Math.floor(rng() * DRIVE_TEMPLATES.length)];
  const driveLayers = layersForFixed(driveTpl.plane, driveTpl.teeth);

  // Pick Drive anchor with room to branch cleanly across the 12x8 plate
  const anchorPool: readonly (readonly [number, number])[] =
    driveTpl.teeth === 36
      ? [
          [2, 4],
          [3, 4],
          [6, 4],
          [3, 2],
          [3, 6],
        ]
      : [
          [2, 4],
          [2, 2],
          [2, 6],
          [3, 4],
          [6, 4],
          [5, 3],
          [5, 5],
        ];
  const [dx0, dy0] = anchorPool[Math.floor(rng() * anchorPool.length)];
  const mirrorX = rng() < 0.35;
  const mirrorY = rng() < 0.5;
  const driveX = mirrorX ? PLATE_WIDTH - dx0 : dx0;
  const driveY = mirrorY ? PLATE_HEIGHT - dy0 : dy0;

  if (!inPlateBounds(driveX, driveY, driveLayers.outerRadius)) return null;

  const nodes: PlacedNode[] = [
    {
      id: 'D',
      x: driveX,
      y: driveY,
      role: 'drive',
      layers: driveLayers,
    },
  ];

  // Helper to expand one player gear from a given parent node on a chosen active plane
  function stepPlayerGear(
    parent: PlacedNode,
    activePlane: Plane,
    preferredKinds: readonly GearKind[],
    openIdx: number
  ): { node: PlacedNode; outPlane: Plane } | null {
    const parentLayer =
      activePlane === 'lower' ? parent.layers.lower : parent.layers.upper;
    if (!parentLayer) return null;

    const kinds = shuffleInPlace([...preferredKinds], rng);
    for (const kind of kinds) {
      const kLayers = layersForKind(kind);
      const childLayer =
        activePlane === 'lower' ? kLayers.lower : kLayers.upper;
      if (!childLayer) continue;

      const meshDist = parentLayer.radius + childLayer.radius;
      const offsets = EXACT_OFFSETS[meshDist];
      if (!offsets) continue;
      const shuffledOffsets = shuffleInPlace([...offsets], rng);

      for (const [ox, oy] of shuffledOffsets) {
        const nx = parent.x + ox;
        const ny = parent.y + oy;
        if (!fitsWithoutConflict(nodes, nx, ny, kLayers)) continue;

        const nextNode: PlacedNode = {
          id: `J${openIdx}`,
          x: nx,
          y: ny,
          role: 'open',
          layers: kLayers,
          kind,
        };
        // Determine output plane: if coaxial C24_12, step to the opposite plane!
        const outPlane: Plane =
          kind === 'C24_12'
            ? activePlane === 'lower'
              ? 'upper'
              : 'lower'
            : activePlane;
        return { node: nextNode, outPlane };
      }
    }
    return null;
  }

  // Decide branch lengths so total backbone gears is 4, 5, or 6 (weighted 5..6 so decoys rarely undercut par 4)
  const rollLen = rng();
  const targetBackboneGears = rollLen < 0.25 ? 4 : rollLen < 0.7 ? 5 : 6;
  const branchALen = targetBackboneGears === 4 ? 2 : 2 + Math.floor(rng() * 2); // 2 or 3
  const branchBLen = targetBackboneGears - branchALen; // 2 or 3
  if (branchBLen < 2 || branchBLen > 3) return null;

  let openCounter = 1;

  // --- Grow Branch A (MUST cross planes via C24_12!) ---
  const coaxPosA = Math.floor(rng() * branchALen); // 0..branchALen-1
  let curA = nodes[0];
  let planeA: Plane = driveTpl.plane;
  const branchANodes: PlacedNode[] = [];

  for (let s = 0; s < branchALen; s++) {
    const forceCoax = s === coaxPosA;
    const pool: GearKind[] = forceCoax
      ? ['C24_12']
      : planeA === 'lower'
        ? ['B24', 'B12']
        : ['S24'];
    const stepped = stepPlayerGear(curA, planeA, pool, openCounter);
    if (!stepped) return null;
    nodes.push(stepped.node);
    branchANodes.push(stepped.node);
    curA = stepped.node;
    planeA = stepped.outPlane;
    openCounter += 1;
  }

  // Attach Target Escapement E1 to the end of Branch A
  const endLayerA = planeA === 'lower' ? curA.layers.lower : curA.layers.upper;
  if (!endLayerA) return null;
  let e1Node: PlacedNode | null = null;
  for (const cand of shuffleInPlace(buildTargetCandidatesForPlane(planeA), rng)) {
    const tLayers = layersForFixed(cand.plane, cand.teeth);
    const meshDist = endLayerA.radius + (cand.teeth / 12);
    const offsets = EXACT_OFFSETS[meshDist];
    if (!offsets) continue;
    for (const [ox, oy] of shuffleInPlace([...offsets], rng)) {
      const nx = curA.x + ox;
      const ny = curA.y + oy;
      if (!fitsWithoutConflict(nodes, nx, ny, tLayers)) continue;
      e1Node = {
        id: 'E1',
        x: nx,
        y: ny,
        role: 'target',
        layers: tLayers,
      };
      break;
    }
    if (e1Node) break;
  }
  if (!e1Node) return null;
  nodes.push(e1Node);

  // --- Grow Branch B (branch from Drive or from first node of Branch A) ---
  const branchFromTrunk = rng() < 0.45 && branchANodes.length >= 1;
  const rootB = branchFromTrunk ? branchANodes[0] : nodes[0];
  let planeB: Plane;
  if (rootB.id === 'D') {
    planeB = driveTpl.plane;
  } else {
    // Pick an available plane on rootB
    planeB =
      rootB.layers.lower && rootB.layers.upper
        ? rng() < 0.5
          ? 'lower'
          : 'upper'
        : rootB.layers.lower
          ? 'lower'
          : 'upper';
  }

  let curB = rootB;
  const allowCoaxB = rng() < 0.45;
  let usedCoaxB = false;

  for (let s = 0; s < branchBLen; s++) {
    const pool: GearKind[] =
      planeB === 'lower'
        ? allowCoaxB && !usedCoaxB
          ? ['B24', 'B12', 'C24_12']
          : ['B24', 'B12']
        : allowCoaxB && !usedCoaxB
          ? ['S24', 'C24_12']
          : ['S24'];
    const stepped = stepPlayerGear(curB, planeB, pool, openCounter);
    if (!stepped) return null;
    if (stepped.node.kind === 'C24_12') usedCoaxB = true;
    nodes.push(stepped.node);
    curB = stepped.node;
    planeB = stepped.outPlane;
    openCounter += 1;
  }

  // Attach Target Escapement E2 to the end of Branch B
  const endLayerB = planeB === 'lower' ? curB.layers.lower : curB.layers.upper;
  if (!endLayerB) return null;
  let e2Node: PlacedNode | null = null;
  for (const cand of shuffleInPlace(buildTargetCandidatesForPlane(planeB), rng)) {
    const tLayers = layersForFixed(cand.plane, cand.teeth);
    const meshDist = endLayerB.radius + (cand.teeth / 12);
    const offsets = EXACT_OFFSETS[meshDist];
    if (!offsets) continue;
    for (const [ox, oy] of shuffleInPlace([...offsets], rng)) {
      const nx = curB.x + ox;
      const ny = curB.y + oy;
      if (!fitsWithoutConflict(nodes, nx, ny, tLayers)) continue;
      // Prefer E2 separated cleanly from E1
      if (distSq({ x: nx, y: ny }, e1Node) < 9) continue;
      e2Node = {
        id: 'E2',
        x: nx,
        y: ny,
        role: 'target',
        layers: tLayers,
      };
      break;
    }
    if (e2Node) break;
  }
  if (!e2Node) return null;
  nodes.push(e2Node);

  // Evaluate the hidden backbone to confirm clean rational RPMs and zero jams
  const backbonePlacements: Placements = {};
  for (const n of nodes) {
    if (n.role === 'open' && n.kind) {
      backbonePlacements[n.id] = n.kind;
    }
  }

  const tempBearings: JewelBearing[] = nodes.map((n) => {
    if (n.role === 'drive') {
      return {
        id: n.id,
        x: n.x,
        y: n.y,
        role: 'drive',
        fixedLower: n.layers.lower,
        fixedUpper: n.layers.upper,
        driveRpm: makeRational(60, 1),
        label: 'Mainspring Drive',
      };
    }
    if (n.role === 'target') {
      return {
        id: n.id,
        x: n.x,
        y: n.y,
        role: 'target',
        fixedLower: n.layers.lower,
        fixedUpper: n.layers.upper,
        targetRpm: makeRational(60, 1), // placeholder before stamping
        label: n.id === 'E1' ? 'Escapement E1' : 'Escapement E2',
      };
    }
    return {
      id: n.id,
      x: n.x,
      y: n.y,
      role: 'open',
      fixedLower: null,
      fixedUpper: null,
      label: `Jewel ${n.id}`,
    };
  });

  const tempTray: TrayStock = { B12: 4, B24: 4, S24: 4, C24_12: 4 };
  const probePuzzle: DailyPuzzle = {
    id: `probe-${seedStr}`,
    mode,
    dateKey,
    puzzleNumber,
    caliberName: 'Probe',
    plateWidth: PLATE_WIDTH,
    plateHeight: PLATE_HEIGHT,
    bearings: tempBearings,
    tray: tempTray,
    par: targetBackboneGears,
    optimalSolution: backbonePlacements,
  };

  const backboneEval = evaluateMovement(probePuzzle, backbonePlacements);
  if (backboneEval.jammed || backboneEval.clearanceConflicts.length > 0) {
    return null;
  }

  const rpmE1 = backboneEval.computedRpm['E1'];
  const rpmE2 = backboneEval.computedRpm['E2'];
  if (!rpmE1 || !rpmE2) return null;
  if (rpmE1.den !== 1 || rpmE2.den !== 1) return null;

  const abs1 = Math.abs(rpmE1.num);
  const abs2 = Math.abs(rpmE2.num);
  if (!ALLOWED_TARGET_RPMS.has(abs1) || !ALLOWED_TARGET_RPMS.has(abs2)) {
    return null;
  }

  // Require at least one non-trivial speed ratio (not both 60 RPM)
  if (abs1 === 60 && abs2 === 60) return null;
  // Require targets to differ in speed or direction
  if (rpmE1.num === rpmE2.num) return null;

  // --- Add Decoy / Cross-Link Ruby Jewels to reach 10..12 total bearings ---
  const desiredTotalBearings = 10 + Math.floor(rng() * 3); // 10, 11, or 12
  const allPoints: Array<{ x: number; y: number }> = nodes.map((n) => ({
    x: n.x,
    y: n.y,
  }));
  const decoyBearings: JewelBearing[] = [];

  let decoyTries = 0;
  while (
    nodes.length + decoyBearings.length < desiredTotalBearings &&
    decoyTries < 80
  ) {
    decoyTries += 1;
    const base = allPoints[Math.floor(rng() * allPoints.length)];
    const dChoice = [2, 3, 4][Math.floor(rng() * 3)];
    const offsets = EXACT_OFFSETS[dChoice];
    const [ox, oy] = offsets[Math.floor(rng() * offsets.length)];
    const nx = base.x + ox;
    const ny = base.y + oy;
    if (!inPlateBounds(nx, ny, 2)) continue;

    // Ensure clean separation (distSq >= 4) from all existing bearings and no arbor collision with fixed 36T
    let validSpot = true;
    for (const p of allPoints) {
      const d2 = distSq({ x: nx, y: ny }, p);
      if (d2 < 4) {
        validSpot = false;
        break;
      }
    }
    if (!validSpot) continue;

    for (const fixed of nodes) {
      if (fixed.role !== 'open') {
        const d2 = distSq({ x: nx, y: ny }, fixed);
        if (d2 <= fixed.layers.outerRadius * fixed.layers.outerRadius) {
          validSpot = false;
          break;
        }
      }
    }
    if (!validSpot) continue;

    // Avoid placing a single decoy that bridges directly between Drive and a Target
    const nearDrive = distSq({ x: nx, y: ny }, nodes[0]) <= 16;
    const nearE1 = distSq({ x: nx, y: ny }, e1Node) <= 16;
    const nearE2 = distSq({ x: nx, y: ny }, e2Node) <= 16;
    if (nearDrive && (nearE1 || nearE2)) continue;

    const id = `J${openCounter}`;
    openCounter += 1;
    decoyBearings.push({
      id,
      x: nx,
      y: ny,
      role: 'open',
      fixedLower: null,
      fixedUpper: null,
      label: `Jewel ${id}`,
    });
    allPoints.push({ x: nx, y: ny });
  }

  if (nodes.length + decoyBearings.length < 10) return null;

  // Stamp exact target RPMs onto E1 & E2 and sort open jewels visually (left-to-right, top-to-bottom)
  const fixedBearings: JewelBearing[] = tempBearings
    .filter((b) => b.role !== 'open')
    .map((b) => {
      if (b.id === 'E1') return { ...b, targetRpm: rpmE1 };
      if (b.id === 'E2') return { ...b, targetRpm: rpmE2 };
      return b;
    });

  const rawOpenBearings: JewelBearing[] = [
    ...tempBearings.filter((b) => b.role === 'open'),
    ...decoyBearings,
  ];
  rawOpenBearings.sort((a, b) => a.x - b.x || a.y - b.y);

  // Rename open jewels cleanly J1..Jk in visual reading order
  const idRemap = new Map<string, string>();
  const finalOpenBearings: JewelBearing[] = rawOpenBearings.map((b, idx) => {
    const newId = `J${idx + 1}`;
    idRemap.set(b.id, newId);
    return {
      ...b,
      id: newId,
      label: `Jewel ${newId}`,
    };
  });

  const remappedBackbone: Placements = {};
  for (const [oldId, kind] of Object.entries(backbonePlacements)) {
    const newId = idRemap.get(oldId);
    if (newId) remappedBackbone[newId] = kind;
  }

  // Construct player gear tray stock (exact backbone counts + 2 spare gears, total 6..8)
  const tray: TrayStock = { B12: 0, B24: 0, S24: 0, C24_12: 0 };
  for (const kind of Object.values(remappedBackbone)) {
    tray[kind] += 1;
  }
  const extraTarget = Math.min(2, 8 - targetBackboneGears);
  const sparePool: GearKind[] = shuffleInPlace([...GEAR_KINDS], rng);
  for (let i = 0; i < extraTarget; i++) {
    tray[sparePool[i % sparePool.length]] += 1;
  }

  // Build candidate puzzle and run EXACT global minimum-gear solver to certify par!
  const caliberPrefix =
    CALIBER_PREFIXES[Math.floor(rng() * CALIBER_PREFIXES.length)];
  const driveCode = `${driveTpl.teeth}${driveTpl.plane === 'lower' ? 'B' : 'S'}`;
  const caliberName = `Caliber ${driveCode} · ${caliberPrefix}`;

  const candidate: DailyPuzzle = {
    id: `${mode}-${dateKey}`,
    mode,
    dateKey,
    puzzleNumber,
    caliberName,
    plateWidth: PLATE_WIDTH,
    plateHeight: PLATE_HEIGHT,
    bearings: [...fixedBearings, ...finalOpenBearings],
    tray,
    par: targetBackboneGears,
    optimalSolution: remappedBackbone,
  };

  // Run complete exact solver!
  const solved = solveMovement(candidate, {
    maxExtraGears: 6,
    maxStates: 10000,
  });
  if (!solved) return null;
  if (solved.gearsUsed < 4 || solved.gearsUsed > 6) return null;

  // Guarantee the certified optimal solution actually requires coaxial 2-plane gearing
  const usesCoaxial = Object.values(solved.placements).some(
    (k) => k === 'C24_12'
  );
  if (!usesCoaxial) return null;

  // Verify total tray is 6..8 gears
  const totalTrayCount =
    tray.B12 + tray.B24 + tray.S24 + tray.C24_12;
  if (totalTrayCount < 6 || totalTrayCount > 8) return null;

  return {
    ...candidate,
    par: solved.gearsUsed,
    optimalSolution: solved.placements,
  };
}

export function generateDailyPuzzle(dateKey: string): DailyPuzzle {
  const puzzleNumber = getPuzzleNumber(dateKey);
  const seedStr = `geartrain:daily:v1:${dateKey}`;

  for (let attempt = 0; attempt < 1500; attempt++) {
    const puzzle = trySynthesizeMovement(
      seedStr,
      dateKey,
      'daily',
      puzzleNumber,
      attempt
    );
    if (puzzle) return puzzle;
  }

  throw new Error(`Failed to synthesize verified daily movement for ${dateKey}`);
}

export function generatePracticePuzzle(practiceIndex: number): DailyPuzzle {
  const safeIndex = Math.max(1, Math.floor(practiceIndex));
  const seedStr = `geartrain:practice:v1:${safeIndex}`;
  const pseudoKey = `P-${String(safeIndex).padStart(3, '0')}`;

  for (let attempt = 0; attempt < 1500; attempt++) {
    const puzzle = trySynthesizeMovement(
      seedStr,
      pseudoKey,
      'practice',
      safeIndex,
      attempt
    );
    if (puzzle) return puzzle;
  }

  throw new Error(
    `Failed to synthesize verified practice movement #${safeIndex}`
  );
}
