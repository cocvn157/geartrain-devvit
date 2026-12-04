import {
  ZERO_RPM,
  eqRational,
  formatRpmCompact,
  transferVelocity,
  type Rational,
} from './rational.js';
import {
  GEAR_KINDS,
  GEAR_SPECS,
  type ClearanceConflict,
  type ConflictReason,
  type DailyPuzzle,
  type GearKind,
  type JamConflict,
  type JewelBearing,
  type LayerSpec,
  type MedalTier,
  type MeshLink,
  type MovementEvaluation,
  type Placements,
  type Plane,
  type TargetStatus,
  type TrayStock,
} from './types.js';

export interface EffectiveLayers {
  readonly lower: LayerSpec | null;
  readonly upper: LayerSpec | null;
  readonly outerRadius: number;
}

export function distSq(
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number }
): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

export function getEffectiveLayers(
  bearing: JewelBearing,
  placedKind?: GearKind
): EffectiveLayers | null {
  if (bearing.role !== 'open') {
    const outerRadius = Math.max(
      bearing.fixedLower?.radius ?? 0,
      bearing.fixedUpper?.radius ?? 0
    );
    if (outerRadius === 0) return null;
    return {
      lower: bearing.fixedLower,
      upper: bearing.fixedUpper,
      outerRadius,
    };
  }
  if (!placedKind) return null;
  const spec = GEAR_SPECS[placedKind];
  return {
    lower: spec.lower,
    upper: spec.upper,
    outerRadius: spec.outerRadius,
  };
}

export interface PairRelation {
  readonly conflict: ConflictReason | null;
  readonly meshPlanes: readonly Plane[];
}

export function checkPairRelation(
  aPos: { readonly x: number; readonly y: number },
  aLayers: EffectiveLayers,
  bPos: { readonly x: number; readonly y: number },
  bLayers: EffectiveLayers
): PairRelation {
  const d2 = distSq(aPos, bPos);
  const meshPlanes: Plane[] = [];

  if (aLayers.lower && bLayers.lower) {
    const sumR = aLayers.lower.radius + bLayers.lower.radius;
    if (d2 < sumR * sumR) {
      return { conflict: 'lower-tooth', meshPlanes: [] };
    }
    if (d2 === sumR * sumR) {
      meshPlanes.push('lower');
    }
  }

  if (aLayers.upper && bLayers.upper) {
    const sumR = aLayers.upper.radius + bLayers.upper.radius;
    if (d2 < sumR * sumR) {
      return { conflict: 'upper-tooth', meshPlanes: [] };
    }
    if (d2 === sumR * sumR) {
      meshPlanes.push('upper');
    }
  }

  const maxOuter = Math.max(aLayers.outerRadius, bLayers.outerRadius);
  if (d2 <= maxOuter * maxOuter) {
    return { conflict: 'arbor', meshPlanes: [] };
  }

  return { conflict: null, meshPlanes };
}

export function countRemainingTray(
  tray: TrayStock,
  placements: Placements
): TrayStock {
  const rem: TrayStock = {
    B12: tray.B12,
    B24: tray.B24,
    S24: tray.S24,
    C24_12: tray.C24_12,
  };
  for (const kind of Object.values(placements)) {
    rem[kind] -= 1;
  }
  return rem;
}

export function isTrayWithinBudget(
  tray: TrayStock,
  placements: Placements
): boolean {
  const rem = countRemainingTray(tray, placements);
  for (const kind of GEAR_KINDS) {
    if (rem[kind] < 0) return false;
  }
  return true;
}

export interface PlacementCheckResult {
  readonly ok: boolean;
  readonly reason: string | null;
  readonly conflicts: readonly ClearanceConflict[];
  readonly meshesWith: readonly { readonly jewelId: string; readonly plane: Plane }[];
}

export function checkPlacementClearance(
  puzzle: DailyPuzzle,
  placements: Placements,
  jewelId: string,
  kind: GearKind
): PlacementCheckResult {
  const targetBearing = puzzle.bearings.find((b) => b.id === jewelId);
  if (!targetBearing) {
    return {
      ok: false,
      reason: `Unknown jewel bearing ${jewelId}`,
      conflicts: [],
      meshesWith: [],
    };
  }
  if (targetBearing.role !== 'open') {
    return {
      ok: false,
      reason: `${targetBearing.label} is a fixed movement component`,
      conflicts: [],
      meshesWith: [],
    };
  }

  const nextPlacements: Placements = { ...placements, [jewelId]: kind };
  if (!isTrayWithinBudget(puzzle.tray, nextPlacements)) {
    return {
      ok: false,
      reason: `No ${GEAR_SPECS[kind].shortLabel} remaining in tray`,
      conflicts: [],
      meshesWith: [],
    };
  }

  const spec = GEAR_SPECS[kind];
  const candidateLayers: EffectiveLayers = {
    lower: spec.lower,
    upper: spec.upper,
    outerRadius: spec.outerRadius,
  };

  const conflicts: ClearanceConflict[] = [];
  const meshesWith: { jewelId: string; plane: Plane }[] = [];

  for (const other of puzzle.bearings) {
    if (other.id === jewelId) continue;
    const otherLayers = getEffectiveLayers(other, placements[other.id]);
    if (!otherLayers) continue;

    const rel = checkPairRelation(targetBearing, candidateLayers, other, otherLayers);
    if (rel.conflict) {
      conflicts.push({
        jewelA: jewelId,
        jewelB: other.id,
        reason: rel.conflict,
      });
    } else {
      for (const plane of rel.meshPlanes) {
        meshesWith.push({ jewelId: other.id, plane });
      }
    }
  }

  if (conflicts.length > 0) {
    const first = conflicts[0];
    const planeText =
      first.reason === 'lower-tooth'
        ? 'lower brass plane'
        : first.reason === 'upper-tooth'
          ? 'upper steel bridge'
          : 'spindle arbor';
    return {
      ok: false,
      reason: `Clearance conflict with ${first.jewelB} on ${planeText}`,
      conflicts,
      meshesWith: [],
    };
  }

  return {
    ok: true,
    reason: null,
    conflicts: [],
    meshesWith,
  };
}

export function evaluateMovement(
  puzzle: DailyPuzzle,
  placements: Placements
): MovementEvaluation {
  const occupied: Array<{
    readonly bearing: JewelBearing;
    readonly layers: EffectiveLayers;
  }> = [];
  const layersById = new Map<string, EffectiveLayers>();

  for (const bearing of puzzle.bearings) {
    const layers = getEffectiveLayers(bearing, placements[bearing.id]);
    if (layers) {
      occupied.push({ bearing, layers });
      layersById.set(bearing.id, layers);
    }
  }

  const clearanceConflicts: ClearanceConflict[] = [];
  const rawEdges: Array<{ fromId: string; toId: string; plane: Plane }> = [];
  const adj = new Map<string, Array<{ toId: string; plane: Plane }>>();

  for (const item of occupied) {
    adj.set(item.bearing.id, []);
  }

  for (let i = 0; i < occupied.length; i++) {
    for (let j = i + 1; j < occupied.length; j++) {
      const a = occupied[i];
      const b = occupied[j];
      const rel = checkPairRelation(a.bearing, a.layers, b.bearing, b.layers);
      if (rel.conflict) {
        clearanceConflicts.push({
          jewelA: a.bearing.id,
          jewelB: b.bearing.id,
          reason: rel.conflict,
        });
      } else {
        for (const plane of rel.meshPlanes) {
          rawEdges.push({ fromId: a.bearing.id, toId: b.bearing.id, plane });
          adj.get(a.bearing.id)!.push({ toId: b.bearing.id, plane });
          adj.get(b.bearing.id)!.push({ toId: a.bearing.id, plane });
        }
      }
    }
  }

  const computedRpm: Record<string, Rational> = {};
  const jamConflicts: JamConflict[] = [];
  const driveBearing = puzzle.bearings.find((b) => b.role === 'drive');

  if (driveBearing && driveBearing.driveRpm) {
    computedRpm[driveBearing.id] = driveBearing.driveRpm;
    const queue: string[] = [driveBearing.id];
    let head = 0;

    while (head < queue.length) {
      const uId = queue[head++];
      const uRpm = computedRpm[uId];
      const uLayers = layersById.get(uId)!;
      const neighbors = adj.get(uId) || [];

      for (const edge of neighbors) {
        const vId = edge.toId;
        const vLayers = layersById.get(vId)!;
        const uSpec = edge.plane === 'lower' ? uLayers.lower : uLayers.upper;
        const vSpec = edge.plane === 'lower' ? vLayers.lower : vLayers.upper;
        if (!uSpec || !vSpec) continue;

        const expectedRpm = transferVelocity(uRpm, uSpec.teeth, vSpec.teeth);
        const existing = computedRpm[vId];

        if (!existing) {
          computedRpm[vId] = expectedRpm;
          queue.push(vId);
        } else if (!eqRational(existing, expectedRpm)) {
          const alreadyLogged = jamConflicts.some(
            (c) =>
              c.plane === edge.plane &&
              ((c.fromId === uId && c.toId === vId) ||
                (c.fromId === vId && c.toId === uId))
          );
          if (!alreadyLogged) {
            jamConflicts.push({
              fromId: uId,
              toId: vId,
              plane: edge.plane,
              existingRpm: existing,
              conflictingRpm: expectedRpm,
            });
          }
        }
      }
    }
  }

  const jammed = jamConflicts.length > 0;
  const poweredIds = new Set(Object.keys(computedRpm));
  const jammedJewelIds = jammed ? Array.from(poweredIds) : [];

  const liveRpm: Record<string, Rational> = {};
  for (const id of poweredIds) {
    liveRpm[id] = jammed ? ZERO_RPM : computedRpm[id];
  }

  const meshLinks: MeshLink[] = rawEdges.map((e) => ({
    fromId: e.fromId,
    toId: e.toId,
    plane: e.plane,
    powered: poweredIds.has(e.fromId) && poweredIds.has(e.toId),
  }));

  const targets: TargetStatus[] = puzzle.bearings
    .filter((b) => b.role === 'target' && b.targetRpm)
    .map((t) => {
      const plane: Plane = t.fixedLower ? 'lower' : 'upper';
      const teeth = (t.fixedLower?.teeth ?? t.fixedUpper?.teeth ?? 24) as 12 | 24 | 36;
      const reached = computedRpm[t.id] ?? null;
      const effective = jammed ? null : reached;
      const satisfied =
        !jammed &&
        clearanceConflicts.length === 0 &&
        effective !== null &&
        eqRational(effective, t.targetRpm!);
      return {
        jewelId: t.id,
        label: t.label,
        plane,
        teeth,
        requiredRpm: t.targetRpm!,
        currentRpm: effective,
        satisfied,
        jammed: jammed && poweredIds.has(t.id),
      };
    });

  const gearsUsed = Object.keys(placements).length;
  const trayOverBudget = !isTrayWithinBudget(puzzle.tray, placements);
  const solved =
    !jammed &&
    clearanceConflicts.length === 0 &&
    !trayOverBudget &&
    targets.length > 0 &&
    targets.every((t) => t.satisfied);

  return {
    meshLinks,
    clearanceConflicts,
    jamConflicts,
    jammed,
    jammedJewelIds,
    computedRpm,
    liveRpm,
    targets,
    gearsUsed,
    trayOverBudget,
    solved,
  };
}

export function isSolvedMovement(
  puzzle: DailyPuzzle,
  placements: Placements
): boolean {
  return evaluateMovement(puzzle, placements).solved;
}

export function computeMedalTier(gearsUsed: number, par: number): MedalTier {
  if (gearsUsed <= par) return 'Gold';
  if (gearsUsed === par + 1) return 'Silver';
  return 'Bronze';
}

export function buildShareCard(params: {
  readonly puzzle: DailyPuzzle;
  readonly gearsUsed: number;
  readonly jamsEncountered: number;
  readonly elapsedSec: number;
  readonly hintsUsed: number;
  readonly streak: number;
}): string {
  const { puzzle, gearsUsed, jamsEncountered, elapsedSec, hintsUsed, streak } = params;
  const tier = computeMedalTier(gearsUsed, puzzle.par).toUpperCase();
  const jamWord = jamsEncountered === 1 ? 'jam' : 'jams';
  const hintWord = hintsUsed === 1 ? 'hint' : 'hints';
  const header =
    puzzle.mode === 'daily'
      ? `GearTrain Daily ${puzzle.dateKey} | ${gearsUsed}/${puzzle.par} ${tier} | ${jamsEncountered} ${jamWord} | ${elapsedSec}s`
      : `GearTrain Practice ${puzzle.caliberName} | ${gearsUsed}/${puzzle.par} ${tier} | ${jamsEncountered} ${jamWord} | ${elapsedSec}s`;

  const targetsSummary = puzzle.bearings
    .filter((b) => b.role === 'target' && b.targetRpm)
    .map((t) => `${t.id} ${formatRpmCompact(t.targetRpm!)}`)
    .join(' · ');

  const footer =
    puzzle.mode === 'daily'
      ? `${puzzle.caliberName} | ${targetsSummary} | ${hintsUsed} ${hintWord} | Streak ${streak}d`
      : `${targetsSummary} | ${hintsUsed} ${hintWord}`;

  return `${header}\n${footer}`;
}
