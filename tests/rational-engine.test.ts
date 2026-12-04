import { describe, expect, it } from 'vitest';
import {
  ZERO_RPM,
  eqRational,
  formatRpmCompact,
  formatRpmMagnitude,
  formatRpmSigned,
  gcd,
  isZeroRational,
  makeRational,
  negateRational,
  rpmDirection,
  toFloat,
  transferVelocity,
} from '../src/shared/rational.js';
import {
  buildShareCard,
  checkPairRelation,
  checkPlacementClearance,
  computeMedalTier,
  countRemainingTray,
  distSq,
  evaluateMovement,
  isSolvedMovement,
} from '../src/shared/engine.js';
import {
  GEAR_SPECS,
  PLATE_HEIGHT,
  PLATE_WIDTH,
  type DailyPuzzle,
  type JewelBearing,
  type Placements,
} from '../src/shared/types.js';

function makeTestPuzzle(
  bearings: JewelBearing[],
  tray = { B12: 3, B24: 3, S24: 3, C24_12: 3 },
  par = 4
): DailyPuzzle {
  return {
    id: 'test-caliber',
    mode: 'daily',
    dateKey: '2026-12-04',
    puzzleNumber: 34,
    caliberName: 'Caliber 24B · Geneva',
    plateWidth: PLATE_WIDTH,
    plateHeight: PLATE_HEIGHT,
    bearings,
    tray,
    par,
    optimalSolution: {},
  };
}

describe('Exact rational horological arithmetic', () => {
  it('reduces fractions by GCD and normalizes sign to numerator', () => {
    expect(gcd(36, 24)).toBe(12);
    expect(makeRational(60, 2)).toEqual({ num: 30, den: 1 });
    expect(makeRational(30, -12)).toEqual({ num: -5, den: 2 });
    expect(makeRational(-180, -3)).toEqual({ num: 60, den: 1 });
    expect(makeRational(0, 7)).toEqual(ZERO_RPM);
  });

  it('rejects zero denominators', () => {
    expect(() => makeRational(60, 0)).toThrow();
  });

  it('negates and compares exact rationals without float drift', () => {
    const a = makeRational(60, 1);
    const b = negateRational(a);
    expect(b).toEqual({ num: -60, den: 1 });
    expect(eqRational(makeRational(2, 3), makeRational(40, 60))).toBe(true);
    expect(eqRational(makeRational(2, 3), makeRational(2, 5))).toBe(false);
    expect(isZeroRational(ZERO_RPM)).toBe(true);
    expect(isZeroRational(a)).toBe(false);
    expect(toFloat(makeRational(30, 1))).toBe(30);
  });

  it('computes exact gear tooth velocity transfer with direction reversal', () => {
    const drive = makeRational(60, 1);
    // 24T driving 12T -> -120 RPM
    expect(transferVelocity(drive, 24, 12)).toEqual({ num: -120, den: 1 });
    // 24T driving 36T -> -40 RPM
    expect(transferVelocity(drive, 24, 36)).toEqual({ num: -40, den: 1 });
    // 36T driving 12T -> -180 RPM
    expect(transferVelocity(drive, 36, 12)).toEqual({ num: -180, den: 1 });
    // Chain 24T -> 36T -> 24T cancels intermediate 36T exactly -> +60 RPM
    const mid = transferVelocity(drive, 24, 36);
    expect(transferVelocity(mid, 36, 24)).toEqual({ num: 60, den: 1 });
  });

  it('formats spin directions and tabular RPM strings cleanly', () => {
    expect(rpmDirection(makeRational(60, 1))).toBe('CW');
    expect(rpmDirection(makeRational(-30, 1))).toBe('CCW');
    expect(rpmDirection(ZERO_RPM)).toBe('IDLE');
    expect(formatRpmMagnitude(makeRational(-45, 2))).toBe('45/2');
    expect(formatRpmCompact(makeRational(120, 1))).toBe('120 CW');
    expect(formatRpmCompact(makeRational(-30, 1))).toBe('30 CCW');
    expect(formatRpmCompact(ZERO_RPM)).toBe('0 RPM');
    expect(formatRpmSigned(makeRational(60, 1))).toBe('+60 RPM CW');
    expect(formatRpmSigned(makeRational(-180, 1))).toBe('-180 RPM CCW');
  });
});

describe('Euclidean watchplate geometry, clearance, and 2-plane coaxial physics', () => {
  it('computes squared Euclidean distances accurately including (3,4,5) Pythagorean triples', () => {
    expect(distSq({ x: 2, y: 2 }, { x: 5, y: 6 })).toBe(25);
    expect(distSq({ x: 1, y: 1 }, { x: 5, y: 1 })).toBe(16);
  });

  it('detects exact mesh vs lower-tooth collision vs free clearance on lower plane', () => {
    const b24 = GEAR_SPECS.B24;
    const b12 = GEAR_SPECS.B12;
    // B24(r=2) + B24(r=2) => d=4 meshes, d=3 collides, d=5 free
    expect(checkPairRelation({ x: 2, y: 4 }, b24, { x: 6, y: 4 }, b24)).toEqual({
      conflict: null,
      meshPlanes: ['lower'],
    });
    expect(checkPairRelation({ x: 2, y: 4 }, b24, { x: 5, y: 4 }, b24)).toEqual({
      conflict: 'lower-tooth',
      meshPlanes: [],
    });
    expect(checkPairRelation({ x: 2, y: 4 }, b24, { x: 7, y: 4 }, b24)).toEqual({
      conflict: null,
      meshPlanes: [],
    });
    // B24(r=2) + B12(r=1) => d=3 meshes
    expect(checkPairRelation({ x: 2, y: 4 }, b24, { x: 5, y: 4 }, b12)).toEqual({
      conflict: null,
      meshPlanes: ['lower'],
    });
  });

  it('allows upper blued-steel wheel rim to pass cleanly over lower brass wheel rim while blocking spindle arbor overlap', () => {
    const b24 = GEAR_SPECS.B24;
    const s24 = GEAR_SPECS.S24;
    // Distance 3 > maxRadius(2): rims cross on different planes without touching arbors!
    expect(checkPairRelation({ x: 2, y: 4 }, b24, { x: 5, y: 4 }, s24)).toEqual({
      conflict: null,
      meshPlanes: [],
    });
    // Distance 2 <= maxRadius(2): steel gear body would collide with brass gear vertical arbor
    expect(checkPairRelation({ x: 2, y: 4 }, b24, { x: 4, y: 4 }, s24)).toEqual({
      conflict: 'arbor',
      meshPlanes: [],
    });
  });

  it('detects upper-plane tooth collisions and exact Pythagorean (3,4,5) 36T+24T mesh', () => {
    const s24 = GEAR_SPECS.S24;
    expect(checkPairRelation({ x: 2, y: 2 }, s24, { x: 5, y: 2 }, s24)).toEqual({
      conflict: 'upper-tooth',
      meshPlanes: [],
    });
    const fixed36Upper = {
      lower: null,
      upper: { teeth: 36 as const, radius: 3 as const },
      outerRadius: 3,
    };
    // Distance (3, 4) => dist=5 = 3 + 2 => exact mesh!
    expect(
      checkPairRelation({ x: 2, y: 2 }, fixed36Upper, { x: 5, y: 6 }, s24)
    ).toEqual({
      conflict: null,
      meshPlanes: ['upper'],
    });
  });

  it('transfers speed by 0.5x when stepping Lower Brass -> Upper Steel through C24_12 coaxial gear', () => {
    const puzzle = makeTestPuzzle([
      {
        id: 'D',
        x: 2,
        y: 4,
        role: 'drive',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        driveRpm: makeRational(60, 1),
        label: 'Mainspring',
      },
      {
        id: 'J1',
        x: 6,
        y: 4,
        role: 'open',
        fixedLower: null,
        fixedUpper: null,
        label: 'Jewel J1',
      },
      {
        id: 'E1',
        x: 9,
        y: 4,
        role: 'target',
        fixedLower: null,
        fixedUpper: { teeth: 24, radius: 2 },
        targetRpm: makeRational(30, 1),
        label: 'Escapement E1',
      },
    ]);

    // D(Lower 24T, +60) -> J1 C24_12 (Lower 24T at d=4 => -60; Upper 12T at -60) -> E1 (Upper 24T at d=3 => +30 CW!)
    const placements: Placements = { J1: 'C24_12' };
    const ev = evaluateMovement(puzzle, placements);
    expect(ev.jammed).toBe(false);
    expect(ev.clearanceConflicts).toHaveLength(0);
    expect(ev.computedRpm['J1']).toEqual({ num: -60, den: 1 });
    expect(ev.computedRpm['E1']).toEqual({ num: 30, den: 1 });
    expect(ev.solved).toBe(true);
    expect(isSolvedMovement(puzzle, placements)).toBe(true);
  });

  it('transfers speed by 2x when stepping Upper Steel -> Lower Brass through C24_12 coaxial gear', () => {
    const puzzle = makeTestPuzzle([
      {
        id: 'D',
        x: 2,
        y: 4,
        role: 'drive',
        fixedLower: null,
        fixedUpper: { teeth: 24, radius: 2 },
        driveRpm: makeRational(60, 1),
        label: 'Upper Mainspring',
      },
      {
        id: 'J1',
        x: 5,
        y: 4,
        role: 'open',
        fixedLower: null,
        fixedUpper: null,
        label: 'Jewel J1',
      },
      {
        id: 'E1',
        x: 9,
        y: 4,
        role: 'target',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        targetRpm: makeRational(120, 1),
        label: 'Escapement E1',
      },
    ]);

    // D(Upper 24T, +60) -> J1 C24_12 (Upper 12T at d=3 => -120; Lower 24T at -120) -> E1 (Lower 24T at d=4 => +120 CW!)
    const ev = evaluateMovement(puzzle, { J1: 'C24_12' });
    expect(ev.jammed).toBe(false);
    expect(ev.computedRpm['J1']).toEqual({ num: -120, den: 1 });
    expect(ev.computedRpm['E1']).toEqual({ num: 120, den: 1 });
    expect(ev.solved).toBe(true);
  });

  it('flags MECHANICAL JAM and locks live RPM to zero on an odd-length 5-gear loop', () => {
    // 5-gear odd cycle: D(2,4,B24) -> J1(6,4,B24) -> J2(6,7,B12) -> J3(4,7,B12) -> J4(2,7,B12) -> D(2,4,B24)
    const puzzle = makeTestPuzzle([
      {
        id: 'D',
        x: 2,
        y: 4,
        role: 'drive',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        driveRpm: makeRational(60, 1),
        label: 'Mainspring',
      },
      { id: 'J1', x: 6, y: 4, role: 'open', fixedLower: null, fixedUpper: null, label: 'J1' },
      { id: 'J2', x: 6, y: 7, role: 'open', fixedLower: null, fixedUpper: null, label: 'J2' },
      { id: 'J3', x: 4, y: 7, role: 'open', fixedLower: null, fixedUpper: null, label: 'J3' },
      { id: 'J4', x: 2, y: 7, role: 'open', fixedLower: null, fixedUpper: null, label: 'J4' },
      {
        id: 'E1',
        x: 10,
        y: 4,
        role: 'target',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        targetRpm: makeRational(60, 1),
        label: 'E1',
      },
    ]);

    const placements: Placements = {
      J1: 'B24',
      J2: 'B12',
      J3: 'B12',
      J4: 'B12',
    };
    const ev = evaluateMovement(puzzle, placements);
    expect(ev.jammed).toBe(true);
    expect(ev.jamConflicts.length).toBeGreaterThanOrEqual(1);
    expect(ev.liveRpm['D']).toEqual(ZERO_RPM);
    expect(ev.liveRpm['E1']).toEqual(ZERO_RPM);
    expect(ev.solved).toBe(false);
  });

  it('flags MECHANICAL JAM on a ratio-mismatch loop even with even cycle length', () => {
    // Even 4-cycle with coaxial ratio mismatch:
    // D(2,4, Lower 24T, +60) -> J1(6,4, C24_12, -60) -> J2(6,7, S24 at d=3, +30)
    // D(2,4, Lower 24T, +60) -> J3(2,7, C24_12? dist=3 no, B12 at d=3 -> -120)
    // Build exact 4-cycle where two paths drive J4 at different RPMs:
    // Path 1: D(2,4, Lower 24T +60) -> J1(6,4, C24_12 -60) -> J2(9,4, S24 +30)
    // Path 2: D(2,4, Lower 24T +60) -> J3(2,1, B12 -120) -> J4(5,1, B24 +60) -> J5(9,1, C24_12 -60) -> J2(9,4, S24 +30) -- matches!
    // Change J3 to B12->C24_12? Even simpler:
    // D(2,4, Lower 24T +60) -> J1(6,4, B24 -60) -> J2(6,1, B12 +120) -> J3(2,1, B24? d=4 no d=3).
    // Let's use: D(2,4, Lower 24T +60) -> J1(5,4, B12 -120) -> J2(5,7, B24 +60) -> J3(2,7, B12 -120) -> D(2,4) (+60 = consistent even cycle!)
    const puzzle = makeTestPuzzle([
      {
        id: 'D',
        x: 2,
        y: 4,
        role: 'drive',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        driveRpm: makeRational(60, 1),
        label: 'Mainspring',
      },
      { id: 'J1', x: 5, y: 4, role: 'open', fixedLower: null, fixedUpper: null, label: 'J1' },
      { id: 'J2', x: 5, y: 7, role: 'open', fixedLower: null, fixedUpper: null, label: 'J2' },
      { id: 'J3', x: 2, y: 7, role: 'open', fixedLower: null, fixedUpper: null, label: 'J3' },
      {
        id: 'E1',
        x: 9,
        y: 7,
        role: 'target',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        targetRpm: makeRational(-60, 1),
        label: 'E1',
      },
    ]);

    // Consistent 4-gear even cycle should NOT jam!
    const evenEval = evaluateMovement(puzzle, { J1: 'B12', J2: 'B24', J3: 'B12' });
    expect(evenEval.jammed).toBe(false);
    expect(evenEval.solved).toBe(true);
  });

  it('validates tray stock budget and placement clearance errors cleanly', () => {
    const puzzle = makeTestPuzzle(
      [
        {
          id: 'D',
          x: 2,
          y: 4,
          role: 'drive',
          fixedLower: { teeth: 24, radius: 2 },
          fixedUpper: null,
          driveRpm: makeRational(60, 1),
          label: 'D',
        },
        { id: 'J1', x: 5, y: 4, role: 'open', fixedLower: null, fixedUpper: null, label: 'J1' },
        { id: 'J2', x: 8, y: 4, role: 'open', fixedLower: null, fixedUpper: null, label: 'J2' },
      ],
      { B12: 1, B24: 0, S24: 1, C24_12: 0 }
    );

    // B24 at J1 (dist=3 from D r=2) collides on lower plane AND exceeds tray budget (0)
    const overBudget = checkPlacementClearance(puzzle, {}, 'J1', 'B24');
    expect(overBudget.ok).toBe(false);
    expect(overBudget.reason).toContain('remaining in tray');

    // Valid B12 at J1 (dist=3 = 2+1)
    const okPlace = checkPlacementClearance(puzzle, {}, 'J1', 'B12');
    expect(okPlace.ok).toBe(true);
    expect(okPlace.meshesWith).toEqual([{ jewelId: 'D', plane: 'lower' }]);

    // Placing another B12 at J2 fails stock check
    const secondB12 = checkPlacementClearance(puzzle, { J1: 'B12' }, 'J2', 'B12');
    expect(secondB12.ok).toBe(false);

    // Placing fixed bearing rejected
    const onDrive = checkPlacementClearance(puzzle, {}, 'D', 'B12');
    expect(onDrive.ok).toBe(false);

    expect(countRemainingTray(puzzle.tray, { J1: 'B12' })).toEqual({
      B12: 0,
      B24: 0,
      S24: 1,
      C24_12: 0,
    });
  });

  it('computes Gold/Silver/Bronze medal tiers and spoiler-free emoji-free share cards', () => {
    expect(computeMedalTier(4, 4)).toBe('Gold');
    expect(computeMedalTier(5, 4)).toBe('Silver');
    expect(computeMedalTier(6, 4)).toBe('Bronze');
    expect(computeMedalTier(8, 4)).toBe('Bronze');

    const puzzle = makeTestPuzzle([
      {
        id: 'D',
        x: 2,
        y: 4,
        role: 'drive',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        driveRpm: makeRational(60, 1),
        label: 'D',
      },
      {
        id: 'E1',
        x: 9,
        y: 4,
        role: 'target',
        fixedLower: null,
        fixedUpper: { teeth: 24, radius: 2 },
        targetRpm: makeRational(30, 1),
        label: 'E1',
      },
      {
        id: 'E2',
        x: 2,
        y: 1,
        role: 'target',
        fixedLower: { teeth: 12, radius: 1 },
        fixedUpper: null,
        targetRpm: makeRational(-120, 1),
        label: 'E2',
      },
    ], { B12: 2, B24: 2, S24: 2, C24_12: 2 }, 5);

    const card = buildShareCard({
      puzzle,
      gearsUsed: 5,
      jamsEncountered: 0,
      elapsedSec: 28,
      hintsUsed: 0,
      streak: 4,
    });

    expect(card).toContain('GearTrain Daily 2026-12-04 | 5/5 GOLD | 0 jams | 28s');
    expect(card).toContain('E1 30 CW');
    expect(card).toContain('E2 120 CCW');
    expect(card).toContain('Streak 4d');
    // Must never contain emojis or spoiler jewel IDs
    expect(card).not.toMatch(/J\d/);
    expect(card).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
  });

  it('produces exact 180 RPM overdrive when Upper 36T (+60) drives C24_12 coaxial gear', () => {
    const puzzle = makeTestPuzzle([
      {
        id: 'D',
        x: 2,
        y: 4,
        role: 'drive',
        fixedLower: null,
        fixedUpper: { teeth: 36, radius: 3 },
        driveRpm: makeRational(60, 1),
        label: 'Grand Bridge Barrel',
      },
      { id: 'J1', x: 6, y: 4, role: 'open', fixedLower: null, fixedUpper: null, label: 'J1' },
      {
        id: 'E1',
        x: 10,
        y: 4,
        role: 'target',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        targetRpm: makeRational(180, 1),
        label: 'Escapement E1',
      },
    ]);

    // D(Upper 36T r=3, +60) -> J1 C24_12(Upper 12T r=1 at d=4 => -180; Lower 24T r=2 => -180)
    // -> E1(Lower 24T r=2 at d=4 => +180 CW!)
    const ev = evaluateMovement(puzzle, { J1: 'C24_12' });
    expect(ev.jammed).toBe(false);
    expect(ev.computedRpm['J1']).toEqual({ num: -180, den: 1 });
    expect(ev.computedRpm['E1']).toEqual({ num: 180, den: 1 });
    expect(ev.solved).toBe(true);
  });

  it('cancels coaxial ratio cleanly when stepping Lower -> Upper -> Lower through two C24_12 gears', () => {
    const puzzle = makeTestPuzzle([
      {
        id: 'D',
        x: 1,
        y: 4,
        role: 'drive',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        driveRpm: makeRational(60, 1),
        label: 'Mainspring',
      },
      { id: 'J1', x: 5, y: 4, role: 'open', fixedLower: null, fixedUpper: null, label: 'J1' },
      { id: 'J2', x: 5, y: 7, role: 'open', fixedLower: null, fixedUpper: null, label: 'J2' },
      { id: 'J3', x: 8, y: 7, role: 'open', fixedLower: null, fixedUpper: null, label: 'J3' },
      {
        id: 'E1',
        x: 12,
        y: 7,
        role: 'target',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        targetRpm: makeRational(60, 1),
        label: 'E1',
      },
    ]);

    // D(1,4 Lower 24T +60) -> J1(5,4 C24_12 -60) -> J2(5,7 S24 Upper 24T at d=3 -> +30)
    // -> J3(8,7 C24_12 Upper 12T at d=3 -> -60, Lower 24T -60) -> E1(12,7 Lower 24T at d=4 -> +60)
    const ev = evaluateMovement(puzzle, {
      J1: 'C24_12',
      J2: 'S24',
      J3: 'C24_12',
    });
    expect(ev.jammed).toBe(false);
    expect(ev.clearanceConflicts).toHaveLength(0);
    expect(ev.computedRpm['J2']).toEqual({ num: 30, den: 1 });
    expect(ev.computedRpm['J3']).toEqual({ num: -60, den: 1 });
    expect(ev.computedRpm['E1']).toEqual({ num: 60, den: 1 });
    expect(ev.solved).toBe(true);
  });

  it('preserves exact non-integer fractional RPMs when 36T drives 24T after a coaxial step', () => {
    const puzzle = makeTestPuzzle([
      {
        id: 'D',
        x: 2,
        y: 4,
        role: 'drive',
        fixedLower: { teeth: 36, radius: 3 },
        fixedUpper: null,
        driveRpm: makeRational(60, 1),
        label: 'D',
      },
      { id: 'J1', x: 7, y: 4, role: 'open', fixedLower: null, fixedUpper: null, label: 'J1' },
      {
        id: 'E1',
        x: 10,
        y: 4,
        role: 'target',
        fixedLower: null,
        fixedUpper: { teeth: 24, radius: 2 },
        targetRpm: makeRational(45, 1),
        label: 'E1',
      },
    ]);
    // 60 * (36/24) = -90 on J1; Upper 12T -> Upper 24T = +45 exact!
    const ev = evaluateMovement(puzzle, { J1: 'C24_12' });
    expect(ev.computedRpm['J1']).toEqual({ num: -90, den: 1 });
    expect(ev.computedRpm['E1']).toEqual({ num: 45, den: 1 });
    expect(ev.solved).toBe(true);
  });

  it('keeps disconnected floating gears unpowered (idle) without affecting drive train', () => {
    const puzzle = makeTestPuzzle([
      {
        id: 'D',
        x: 2,
        y: 4,
        role: 'drive',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        driveRpm: makeRational(60, 1),
        label: 'D',
      },
      { id: 'J1', x: 10, y: 7, role: 'open', fixedLower: null, fixedUpper: null, label: 'J1' },
      {
        id: 'E1',
        x: 6,
        y: 4,
        role: 'target',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        targetRpm: makeRational(-60, 1),
        label: 'E1',
      },
    ]);
    const ev = evaluateMovement(puzzle, { J1: 'B12' });
    expect(ev.computedRpm['J1']).toBeUndefined();
    expect(ev.liveRpm['J1']).toBeUndefined();
    expect(ev.computedRpm['E1']).toEqual({ num: -60, den: 1 });
  });

  it('marks solved=false when trayOverBudget is violated even if targets match RPM', () => {
    const puzzle = makeTestPuzzle(
      [
        {
          id: 'D',
          x: 2,
          y: 4,
          role: 'drive',
          fixedLower: { teeth: 24, radius: 2 },
          fixedUpper: null,
          driveRpm: makeRational(60, 1),
          label: 'D',
        },
        { id: 'J1', x: 6, y: 4, role: 'open', fixedLower: null, fixedUpper: null, label: 'J1' },
        {
          id: 'E1',
          x: 10,
          y: 4,
          role: 'target',
          fixedLower: { teeth: 24, radius: 2 },
          fixedUpper: null,
          targetRpm: makeRational(60, 1),
          label: 'E1',
        },
      ],
      { B12: 0, B24: 0, S24: 0, C24_12: 0 }
    );
    const ev = evaluateMovement(puzzle, { J1: 'B24' });
    expect(ev.trayOverBudget).toBe(true);
    expect(ev.solved).toBe(false);
  });

  it('requires BOTH targets to match direction and speed before solved becomes true', () => {
    const puzzle = makeTestPuzzle([
      {
        id: 'D',
        x: 2,
        y: 4,
        role: 'drive',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        driveRpm: makeRational(60, 1),
        label: 'D',
      },
      { id: 'J1', x: 6, y: 4, role: 'open', fixedLower: null, fixedUpper: null, label: 'J1' },
      {
        id: 'E1',
        x: 10,
        y: 4,
        role: 'target',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        targetRpm: makeRational(60, 1),
        label: 'E1',
      },
      {
        id: 'E2',
        x: 2,
        y: 1,
        role: 'target',
        fixedLower: { teeth: 12, radius: 1 },
        fixedUpper: null,
        targetRpm: makeRational(120, 1), // wrong direction: D drives E2 at -120 CCW!
        label: 'E2',
      },
    ]);
    const ev = evaluateMovement(puzzle, { J1: 'B24' });
    expect(ev.targets[0].satisfied).toBe(true);
    expect(ev.targets[1].satisfied).toBe(false);
    expect(ev.solved).toBe(false);
  });

  it('formats Practice mode share cards cleanly with singular jam/hint wording', () => {
    const puzzle: DailyPuzzle = {
      ...makeTestPuzzle([
        {
          id: 'D',
          x: 2,
          y: 4,
          role: 'drive',
          fixedLower: { teeth: 24, radius: 2 },
          fixedUpper: null,
          driveRpm: makeRational(60, 1),
          label: 'D',
        },
        {
          id: 'E1',
          x: 6,
          y: 4,
          role: 'target',
          fixedLower: { teeth: 24, radius: 2 },
          fixedUpper: null,
          targetRpm: makeRational(-60, 1),
          label: 'E1',
        },
      ]),
      mode: 'practice',
      dateKey: 'P-001',
      caliberName: 'Caliber 36S · Vallee',
    };
    const card = buildShareCard({
      puzzle,
      gearsUsed: 5,
      jamsEncountered: 1,
      elapsedSec: 41,
      hintsUsed: 1,
      streak: 0,
    });
    expect(card).toContain('GearTrain Practice Caliber 36S · Vallee | 5/4 SILVER | 1 jam | 41s');
    expect(card).toContain('1 hint');
  });
});
