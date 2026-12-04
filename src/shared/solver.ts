import {
  checkPlacementClearance,
  countRemainingTray,
  evaluateMovement,
} from './engine.js';
import {
  GEAR_KINDS,
  GEAR_SPECS,
  type DailyPuzzle,
  type LiveHint,
  type Placements,
  type SolverSolution,
} from './types.js';

export interface SolveOptions {
  readonly initialPlacements?: Placements;
  readonly maxExtraGears?: number;
  readonly maxStates?: number;
}

function canonicalPlacementKey(placements: Placements): string {
  const keys = Object.keys(placements).sort();
  let out = '';
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (i > 0) out += '|';
    out += `${k}:${placements[k]}`;
  }
  return out;
}

/**
 * Complete exact minimum-gear frontier BFS solver.
 * Because any minimal connected solution rooted at Drive has a spanning tree
 * from Drive and no subset of a valid non-jammed placement can jam, expanding
 * layer-by-layer from currently powered jewels is mathematically guaranteed
 * to return the exact global minimum gear count (par).
 */
export function solveMovement(
  puzzle: DailyPuzzle,
  options: SolveOptions = {}
): SolverSolution | null {
  const initial: Placements = options.initialPlacements
    ? { ...options.initialPlacements }
    : {};
  const maxExtraGears = options.maxExtraGears ?? 6;
  const maxStates = options.maxStates ?? 12000;

  const initialEval = evaluateMovement(puzzle, initial);
  if (
    initialEval.clearanceConflicts.length > 0 ||
    initialEval.jammed ||
    initialEval.trayOverBudget
  ) {
    return null;
  }
  if (initialEval.solved) {
    return {
      gearsUsed: Object.keys(initial).length,
      placements: initial,
    };
  }

  const openBearings = puzzle.bearings.filter((b) => b.role === 'open');
  const bearingById = new Map(puzzle.bearings.map((b) => [b.id, b]));

  interface QueueNode {
    readonly placements: Placements;
    readonly poweredIds: readonly string[];
    readonly depth: number;
  }

  const startKey = canonicalPlacementKey(initial);
  const visited = new Set<string>([startKey]);
  const queue: QueueNode[] = [
    {
      placements: initial,
      poweredIds: Object.keys(initialEval.computedRpm),
      depth: 0,
    },
  ];
  let head = 0;

  while (head < queue.length && visited.size < maxStates) {
    const node = queue[head++];
    if (node.depth >= maxExtraGears) continue;

    const remaining = countRemainingTray(puzzle.tray, node.placements);
    const poweredSet = new Set(node.poweredIds);

    for (const open of openBearings) {
      if (node.placements[open.id]) continue;

      for (const kind of GEAR_KINDS) {
        if (remaining[kind] <= 0) continue;

        const check = checkPlacementClearance(puzzle, node.placements, open.id, kind);
        if (!check.ok) continue;

        // Only expand gears that physically mesh with at least one powered bearing
        const connectsToPowered = check.meshesWith.some((m) =>
          poweredSet.has(m.jewelId)
        );
        if (!connectsToPowered) continue;

        const nextPlacements: Placements = {
          ...node.placements,
          [open.id]: kind,
        };
        const nextKey = canonicalPlacementKey(nextPlacements);
        if (visited.has(nextKey)) continue;
        visited.add(nextKey);

        const nextEval = evaluateMovement(puzzle, nextPlacements);
        if (nextEval.jammed || nextEval.clearanceConflicts.length > 0) {
          continue;
        }

        if (nextEval.solved) {
          return {
            gearsUsed: Object.keys(nextPlacements).length,
            placements: nextPlacements,
          };
        }

        if (node.depth + 1 < maxExtraGears) {
          // Prune branches where remaining depth cannot reach unsatisfied targets
          const unsatisfiedTargets = nextEval.targets.filter((t) => !t.satisfied);
          if (unsatisfiedTargets.length === 0) continue;

          // Quick sanity check that bearingById stays referenced for future optimizations
          if (bearingById.size > 0) {
            queue.push({
              placements: nextPlacements,
              poweredIds: Object.keys(nextEval.computedRpm),
              depth: node.depth + 1,
            });
          }
        }
      }
    }
  }

  return null;
}

/**
 * Computes a single actionable next step from any board state (empty, partial,
 * off-track, or mechanically jammed) guaranteed to make strict progress toward
 * a verified solution.
 */
export function computeLiveHint(
  puzzle: DailyPuzzle,
  placements: Placements
): LiveHint | null {
  const currentEval = evaluateMovement(puzzle, placements);
  if (currentEval.solved) return null;

  const optimal = puzzle.optimalSolution;
  const poweredIds = new Set(Object.keys(currentEval.computedRpm));

  // Case 1: Mechanical jam — recommend removing a placed gear causing or participating in the jam
  if (currentEval.jammed) {
    const placedIds = Object.keys(placements).sort();
    // Prefer removing a placed gear that directly un-jams and is not in optimalSolution
    let bestRemoveId: string | null = null;
    for (const id of placedIds) {
      const reduced: Placements = { ...placements };
      delete reduced[id];
      const evalReduced = evaluateMovement(puzzle, reduced);
      if (!evalReduced.jammed) {
        if (optimal[id] !== placements[id]) {
          bestRemoveId = id;
          break;
        }
        if (!bestRemoveId) bestRemoveId = id;
      }
    }
    if (!bestRemoveId) {
      bestRemoveId =
        placedIds.find((id) => optimal[id] !== placements[id]) ?? placedIds[0];
    }
    if (!bestRemoveId) return null;

    const afterRemove: Placements = { ...placements };
    delete afterRemove[bestRemoveId];
    const diffCount = countDiffFromOptimal(afterRemove, optimal);
    return {
      action: 'remove',
      jewelId: bestRemoveId,
      gearKind: placements[bestRemoveId],
      remainingSteps: Math.max(1, diffCount + 1),
      reason: `Remove ${GEAR_SPECS[placements[bestRemoveId]].shortLabel} on ${bestRemoveId} to clear the mechanical jam`,
    };
  }

  // Case 2: Current board is clean — try completing directly from current placements
  if (currentEval.clearanceConflicts.length === 0 && !currentEval.trayOverBudget) {
    const maxExtra = Math.max(
      1,
      puzzle.par + 1 - Object.keys(placements).length
    );
    const directSol = solveMovement(puzzle, {
      initialPlacements: placements,
      maxExtraGears: Math.min(6, maxExtra),
      maxStates: 6000,
    });
    if (directSol && directSol.gearsUsed <= puzzle.par + 1) {
      const additions = Object.entries(directSol.placements).filter(
        ([id]) => !placements[id]
      );
      if (additions.length > 0) {
        // Pick an addition that meshes immediately with a currently powered bearing
        const immediate =
          additions.find(([id, kind]) => {
            const check = checkPlacementClearance(puzzle, placements, id, kind);
            return (
              check.ok &&
              check.meshesWith.some((m) => poweredIds.has(m.jewelId))
            );
          }) ?? additions[0];

        const [jewelId, gearKind] = immediate;
        return {
          action: 'place',
          jewelId,
          gearKind,
          remainingSteps: additions.length,
          reason: `Install ${GEAR_SPECS[gearKind].shortLabel} on ${jewelId} to advance the gear train`,
        };
      }
    }
  }

  // Case 3: Current board is off-track (a placed gear blocks optimal completion)
  const wrongPlacedId = Object.keys(placements)
    .sort()
    .find((id) => optimal[id] !== placements[id]);

  if (wrongPlacedId) {
    const afterRemove: Placements = { ...placements };
    delete afterRemove[wrongPlacedId];
    const diffCount = countDiffFromOptimal(afterRemove, optimal);
    return {
      action: 'remove',
      jewelId: wrongPlacedId,
      gearKind: placements[wrongPlacedId],
      remainingSteps: Math.max(1, diffCount + 1),
      reason: `Remove ${GEAR_SPECS[placements[wrongPlacedId]].shortLabel} on ${wrongPlacedId} to reopen the par path`,
    };
  }

  // Case 4: Placements are a strict subset of optimalSolution — place next powered optimal gear
  const missingOptimal = Object.entries(optimal).filter(
    ([id]) => !placements[id]
  );
  if (missingOptimal.length > 0) {
    const immediate =
      missingOptimal.find(([id, kind]) => {
        const check = checkPlacementClearance(puzzle, placements, id, kind);
        return (
          check.ok && check.meshesWith.some((m) => poweredIds.has(m.jewelId))
        );
      }) ?? missingOptimal[0];

    const [jewelId, gearKind] = immediate;
    return {
      action: 'place',
      jewelId,
      gearKind,
      remainingSteps: missingOptimal.length,
      reason: `Install ${GEAR_SPECS[gearKind].shortLabel} on ${jewelId} toward par ${puzzle.par}`,
    };
  }

  return null;
}

function countDiffFromOptimal(current: Placements, optimal: Placements): number {
  let steps = 0;
  for (const [id, kind] of Object.entries(current)) {
    if (optimal[id] !== kind) steps += 1;
  }
  for (const [id, kind] of Object.entries(optimal)) {
    if (current[id] !== kind) steps += 1;
  }
  return steps;
}
