import type { DailyPuzzle, MovementEvaluation, Placements } from '../shared/types.js';
import { getEffectiveLayers } from '../shared/engine.js';

const pathCache = new Map<string, string>();

/**
 * Generates an exact procedural involute-style trapezoidal gear SVG path centered at (0, 0).
 * Tooth #0 tip is centered at angle 0 rad (+X axis) so phase locking equations align cleanly.
 */
export function buildGearPath(
  teeth: number,
  pitchRadius: number,
  addendum = 4.2,
  dedendum = 5.0
): string {
  const key = `${teeth}:${pitchRadius.toFixed(1)}:${addendum.toFixed(1)}:${dedendum.toFixed(1)}`;
  const cached = pathCache.get(key);
  if (cached) return cached;

  const rOuter = pitchRadius + addendum;
  const rRoot = Math.max(8, pitchRadius - dedendum);
  const step = (Math.PI * 2) / teeth;

  // Symmetric around angle 0 for tooth 0:
  // tip spans [-0.15*step .. +0.15*step], flank to root at ±0.29*step, root spans to ±0.5*step
  const halfTip = step * 0.14;
  const halfBase = step * 0.28;

  const pts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const aRootLeft = a - halfBase;
    const aTipLeft = a - halfTip;
    const aTipRight = a + halfTip;
    const aRootRight = a + halfBase;

    const p1x = Math.cos(aRootLeft) * rRoot;
    const p1y = Math.sin(aRootLeft) * rRoot;
    const p2x = Math.cos(aTipLeft) * rOuter;
    const p2y = Math.sin(aTipLeft) * rOuter;
    const p3x = Math.cos(aTipRight) * rOuter;
    const p3y = Math.sin(aTipRight) * rOuter;
    const p4x = Math.cos(aRootRight) * rRoot;
    const p4y = Math.sin(aRootRight) * rRoot;

    const cmd = i === 0 ? 'M' : 'L';
    pts.push(
      `${cmd}${p1x.toFixed(2)},${p1y.toFixed(2)} L${p2x.toFixed(2)},${p2y.toFixed(2)} L${p3x.toFixed(2)},${p3y.toFixed(2)} L${p4x.toFixed(2)},${p4y.toFixed(2)}`
    );
  }
  const d = `${pts.join(' ')} Z`;
  pathCache.set(key, d);
  return d;
}

/**
 * Generates classic Swiss watchmaker wheel spokes (4 or 5 circular sector cutouts)
 * for larger 24T and 36T wheels so lower gears remain subtly visible through upper wheels.
 */
export function buildSpokeCutouts(
  pitchRadius: number,
  spokeCount = 5
): string[] {
  const rInner = Math.max(12, pitchRadius * 0.34);
  const rOuter = Math.max(rInner + 6, pitchRadius * 0.72);
  const step = (Math.PI * 2) / spokeCount;
  const spokeHalfGap = 0.17; // rad half-width of each solid spoke arm

  const paths: string[] = [];
  for (let i = 0; i < spokeCount; i++) {
    const a0 = i * step + spokeHalfGap;
    const a1 = (i + 1) * step - spokeHalfGap;
    if (a1 <= a0) continue;

    const ix0 = Math.cos(a0) * rInner;
    const iy0 = Math.sin(a0) * rInner;
    const ox0 = Math.cos(a0) * rOuter;
    const oy0 = Math.sin(a0) * rOuter;
    const ox1 = Math.cos(a1) * rOuter;
    const oy1 = Math.sin(a1) * rOuter;
    const ix1 = Math.cos(a1) * rInner;
    const iy1 = Math.sin(a1) * rInner;

    const largeArc = a1 - a0 > Math.PI ? 1 : 0;
    paths.push(
      `M${ix0.toFixed(2)},${iy0.toFixed(2)} L${ox0.toFixed(2)},${oy0.toFixed(2)} A${rOuter.toFixed(2)},${rOuter.toFixed(2)} 0 ${largeArc} 1 ${ox1.toFixed(2)},${oy1.toFixed(2)} L${ix1.toFixed(2)},${iy1.toFixed(2)} A${rInner.toFixed(2)},${rInner.toFixed(2)} 0 ${largeArc} 0 ${ix0.toFixed(2)},${iy0.toFixed(2)} Z`
    );
  }
  return paths;
}

/**
 * Computes exact initial angular phase (degrees) for every bearing via BFS from Drive
 * so meshed gear teeth visually interlock tooth-into-valley at every frame.
 */
export function computeMeshPhaseAngles(
  puzzle: DailyPuzzle,
  placements: Placements,
  evaluation: MovementEvaluation
): Record<string, number> {
  const phases: Record<string, number> = {};
  const bearingById = new Map(puzzle.bearings.map((b) => [b.id, b]));
  const drive = puzzle.bearings.find((b) => b.role === 'drive');
  if (!drive) return phases;

  const adj = new Map<string, Array<{ toId: string; plane: 'lower' | 'upper' }>>();
  for (const b of puzzle.bearings) adj.set(b.id, []);
  for (const link of evaluation.meshLinks) {
    adj.get(link.fromId)?.push({ toId: link.toId, plane: link.plane });
    adj.get(link.toId)?.push({ toId: link.fromId, plane: link.plane });
  }

  phases[drive.id] = 0;
  const queue: string[] = [drive.id];
  let head = 0;

  while (head < queue.length) {
    const uId = queue[head++];
    const uBearing = bearingById.get(uId);
    if (!uBearing) continue;
    const uLayers = getEffectiveLayers(uBearing, placements[uId]);
    if (!uLayers) continue;

    for (const edge of adj.get(uId) || []) {
      if (phases[edge.toId] !== undefined) continue;
      const vBearing = bearingById.get(edge.toId);
      if (!vBearing) continue;
      const vLayers = getEffectiveLayers(vBearing, placements[edge.toId]);
      if (!vLayers) continue;

      const uSpec = edge.plane === 'lower' ? uLayers.lower : uLayers.upper;
      const vSpec = edge.plane === 'lower' ? vLayers.lower : vLayers.upper;
      if (!uSpec || !vSpec) continue;

      const alphaDeg =
        (Math.atan2(vBearing.y - uBearing.y, vBearing.x - uBearing.x) * 180) /
        Math.PI;
      const phiU = phases[uId];
      // Tooth-to-valley lock: (alpha - phiU)*Nu + (alpha + 180 - phiV)*Nv = 180 (mod 360)
      const phiV =
        alphaDeg + 180 + ((alphaDeg - phiU) * uSpec.teeth - 180) / vSpec.teeth;
      phases[edge.toId] = phiV;
      queue.push(edge.toId);
    }
  }

  return phases;
}
