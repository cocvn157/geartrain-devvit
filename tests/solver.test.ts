import { describe, expect, it } from 'vitest';
import { evaluateMovement } from '../src/shared/engine.js';
import { makeRational } from '../src/shared/rational.js';
import { computeLiveHint, solveMovement } from '../src/shared/solver.js';
import {
  PLATE_HEIGHT,
  PLATE_WIDTH,
  type DailyPuzzle,
  type Placements,
} from '../src/shared/types.js';

function buildCraftedTwoTargetPuzzle(): DailyPuzzle {
  // Drive D(2,2, Lower 24T, +60)
  // Branch 1 (Coaxial step-down to -30 RPM CCW):
  //   J1(6,2): C24_12 (Lower 24T d=4 -> -60, Upper 12T -60)
  //   J2(9,2): S24 (Upper 24T d=3 -> +30)
  //   E1(9,6): Target Upper 24T (d=4 -> -30 CCW)
  // Branch 2 (Lower train to -60 RPM CCW):
  //   J3(2,5): B12 (Lower 12T d=3 -> -120)
  //   J4(2,7): B12 (Lower 12T d=2 -> +120)
  //   E2(5,7): Target Lower 24T (d=3 -> -60 CCW)
  return {
    id: 'crafted-solver-test',
    mode: 'daily',
    dateKey: '2026-12-04',
    puzzleNumber: 34,
    caliberName: 'Caliber 24B · Crafted',
    plateWidth: PLATE_WIDTH,
    plateHeight: PLATE_HEIGHT,
    bearings: [
      {
        id: 'D',
        x: 2,
        y: 2,
        role: 'drive',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        driveRpm: makeRational(60, 1),
        label: 'Mainspring Drive',
      },
      {
        id: 'E1',
        x: 9,
        y: 6,
        role: 'target',
        fixedLower: null,
        fixedUpper: { teeth: 24, radius: 2 },
        targetRpm: makeRational(-30, 1),
        label: 'Escapement E1',
      },
      {
        id: 'E2',
        x: 5,
        y: 7,
        role: 'target',
        fixedLower: { teeth: 24, radius: 2 },
        fixedUpper: null,
        targetRpm: makeRational(-60, 1),
        label: 'Escapement E2',
      },
      { id: 'J1', x: 6, y: 2, role: 'open', fixedLower: null, fixedUpper: null, label: 'Jewel J1' },
      { id: 'J2', x: 9, y: 2, role: 'open', fixedLower: null, fixedUpper: null, label: 'Jewel J2' },
      { id: 'J3', x: 2, y: 5, role: 'open', fixedLower: null, fixedUpper: null, label: 'Jewel J3' },
      { id: 'J4', x: 2, y: 7, role: 'open', fixedLower: null, fixedUpper: null, label: 'Jewel J4' },
      { id: 'J5', x: 6, y: 5, role: 'open', fixedLower: null, fixedUpper: null, label: 'Jewel J5' },
      { id: 'J6', x: 11, y: 2, role: 'open', fixedLower: null, fixedUpper: null, label: 'Jewel J6' },
      { id: 'J7', x: 11, y: 6, role: 'open', fixedLower: null, fixedUpper: null, label: 'Jewel J7' },
    ],
    tray: { B12: 2, B24: 2, S24: 2, C24_12: 1 },
    par: 4,
    optimalSolution: {
      J1: 'C24_12',
      J2: 'S24',
      J3: 'B12',
      J4: 'B12',
    },
  };
}

describe('Exact minimum-gear frontier BFS solver and live hints', () => {
  it('finds the exact global minimum par solution including coaxial plane transition', () => {
    const puzzle = buildCraftedTwoTargetPuzzle();
    const sol = solveMovement(puzzle);
    expect(sol).not.toBeNull();
    expect(sol!.gearsUsed).toBe(4);

    const ev = evaluateMovement(puzzle, sol!.placements);
    expect(ev.solved).toBe(true);
    expect(ev.jammed).toBe(false);
    expect(ev.computedRpm['E1']).toEqual({ num: -30, den: 1 });
    expect(ev.computedRpm['E2']).toEqual({ num: -60, den: 1 });
  });

  it('solves Pythagorean (3,4,5) diagonal 36T-to-24T meshes cleanly', () => {
    // D(2,2, Upper 36T, +60) -> J1(5,6): S24 at dist=(3,4)=5 -> -90 RPM
    // -> E1(9,6): Upper 24T at dist=4 -> +90 RPM!
    const puzzle: DailyPuzzle = {
      id: 'pythag-test',
      mode: 'practice',
      dateKey: 'P-001',
      puzzleNumber: 1,
      caliberName: 'Caliber 36S · Diagonal',
      plateWidth: PLATE_WIDTH,
      plateHeight: PLATE_HEIGHT,
      bearings: [
        {
          id: 'D',
          x: 2,
          y: 2,
          role: 'drive',
          fixedLower: null,
          fixedUpper: { teeth: 36, radius: 3 },
          driveRpm: makeRational(60, 1),
          label: 'Grand Barrel',
        },
        {
          id: 'J1',
          x: 5,
          y: 6,
          role: 'open',
          fixedLower: null,
          fixedUpper: null,
          label: 'Jewel J1',
        },
        {
          id: 'E1',
          x: 9,
          y: 6,
          role: 'target',
          fixedLower: null,
          fixedUpper: { teeth: 24, radius: 2 },
          targetRpm: makeRational(90, 1),
          label: 'Escapement E1',
        },
      ],
      tray: { B12: 1, B24: 1, S24: 1, C24_12: 1 },
      par: 1,
      optimalSolution: { J1: 'S24' },
    };

    const sol = solveMovement(puzzle);
    expect(sol).not.toBeNull();
    expect(sol!.gearsUsed).toBe(1);
    expect(sol!.placements).toEqual({ J1: 'S24' });
  });

  it('returns null when tray lacks the required coaxial gear', () => {
    const puzzle = buildCraftedTwoTargetPuzzle();
    const impossible: DailyPuzzle = {
      ...puzzle,
      tray: { B12: 2, B24: 2, S24: 2, C24_12: 0 },
    };
    expect(solveMovement(impossible)).toBeNull();
  });

  it('guides a player step-by-step from empty plate to exact par solution via computeLiveHint', () => {
    const puzzle = buildCraftedTwoTargetPuzzle();
    const placements: Placements = {};

    for (let step = 0; step < 6; step++) {
      const ev = evaluateMovement(puzzle, placements);
      if (ev.solved) break;
      const hint = computeLiveHint(puzzle, placements);
      expect(hint).not.toBeNull();
      expect(hint!.action).toBe('place');
      placements[hint!.jewelId] = hint!.gearKind;
    }

    const finalEval = evaluateMovement(puzzle, placements);
    expect(finalEval.solved).toBe(true);
    expect(finalEval.gearsUsed).toBe(puzzle.par);
    expect(computeLiveHint(puzzle, placements)).toBeNull();
  });

  it('detects off-track decoy gear placements and recommends removing them first', () => {
    const puzzle = buildCraftedTwoTargetPuzzle();
    // Place wrong gear type on J1 (B24 instead of C24_12, which exhausts or blocks coaxial step)
    const offTrack: Placements = {
      J1: 'B24',
      J6: 'B12',
    };
    const hint = computeLiveHint(puzzle, offTrack);
    expect(hint).not.toBeNull();
    expect(hint!.action).toBe('remove');
    expect(['J1', 'J6']).toContain(hint!.jewelId);
  });

  it('recovers automatically from a Mechanical Jam by instructing removal of a jamming gear', () => {
    // Odd-cycle jam puzzle
    const puzzle: DailyPuzzle = {
      id: 'jam-hint-test',
      mode: 'daily',
      dateKey: '2026-12-04',
      puzzleNumber: 34,
      caliberName: 'Caliber 24B · JamTest',
      plateWidth: PLATE_WIDTH,
      plateHeight: PLATE_HEIGHT,
      bearings: [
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
      ],
      tray: { B12: 3, B24: 2, S24: 1, C24_12: 0 },
      par: 1,
      optimalSolution: { J1: 'B24' },
    };

    const jammedBoard: Placements = {
      J1: 'B24',
      J2: 'B12',
      J3: 'B12',
      J4: 'B12',
    };
    expect(evaluateMovement(puzzle, jammedBoard).jammed).toBe(true);

    const hint = computeLiveHint(puzzle, jammedBoard);
    expect(hint).not.toBeNull();
    expect(hint!.action).toBe('remove');
    expect(hint!.reason.toLowerCase()).toContain('jam');
    // Removing hinted gear should immediately clear the jam
    const nextBoard: Placements = { ...jammedBoard };
    delete nextBoard[hint!.jewelId];
    expect(evaluateMovement(puzzle, nextBoard).jammed).toBe(false);
  });

  it('respects maxExtraGears depth cutoff when searching for shorter solutions', () => {
    const puzzle = buildCraftedTwoTargetPuzzle();
    // Par is 4, so cap at 3 must return null
    expect(solveMovement(puzzle, { maxExtraGears: 3 })).toBeNull();
    expect(solveMovement(puzzle, { maxExtraGears: 4 })?.gearsUsed).toBe(4);
  });

  it('solves Upper-to-Lower 2x overdrive calibers requiring C24_12', () => {
    const puzzle: DailyPuzzle = {
      id: 'overdrive-test',
      mode: 'practice',
      dateKey: 'P-002',
      puzzleNumber: 2,
      caliberName: 'Caliber 24S · Overdrive',
      plateWidth: PLATE_WIDTH,
      plateHeight: PLATE_HEIGHT,
      bearings: [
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
        { id: 'J1', x: 5, y: 4, role: 'open', fixedLower: null, fixedUpper: null, label: 'J1' },
        { id: 'J2', x: 9, y: 4, role: 'open', fixedLower: null, fixedUpper: null, label: 'J2' },
        {
          id: 'E1',
          x: 9,
          y: 7,
          role: 'target',
          fixedLower: { teeth: 12, radius: 1 },
          fixedUpper: null,
          targetRpm: makeRational(-240, 1),
          label: 'E1',
        },
      ],
      tray: { B12: 1, B24: 1, S24: 1, C24_12: 1 },
      par: 2,
      optimalSolution: { J1: 'C24_12', J2: 'B24' },
    };
    const sol = solveMovement(puzzle);
    expect(sol).not.toBeNull();
    expect(sol!.gearsUsed).toBe(2);
    expect(sol!.placements).toEqual({ J1: 'C24_12', J2: 'B24' });
  });

  it('completes directly from partial valid progress without removing good gears', () => {
    const puzzle = buildCraftedTwoTargetPuzzle();
    const partial: Placements = { J1: 'C24_12', J3: 'B12' };
    const hint = computeLiveHint(puzzle, partial);
    expect(hint).not.toBeNull();
    expect(hint!.action).toBe('place');
    expect(['J2', 'J4']).toContain(hint!.jewelId);
    expect(hint!.remainingSteps).toBe(2);
  });

  it('converges from an off-track board with wrong gear types all the way to solved Gold Par', () => {
    const puzzle = buildCraftedTwoTargetPuzzle();
    const board: Placements = {
      J1: 'B24', // wrong type on optimal jewel
      J6: 'B12', // decoy jewel
    };
    for (let i = 0; i < 10; i++) {
      if (evaluateMovement(puzzle, board).solved) break;
      const hint = computeLiveHint(puzzle, board);
      expect(hint).not.toBeNull();
      if (hint!.action === 'remove') {
        delete board[hint!.jewelId];
      } else {
        board[hint!.jewelId] = hint!.gearKind;
      }
    }
    const finalEval = evaluateMovement(puzzle, board);
    expect(finalEval.solved).toBe(true);
    expect(finalEval.gearsUsed).toBe(puzzle.par);
  });

  it('returns null from solveMovement when initialPlacements are already jammed', () => {
    const puzzle = buildCraftedTwoTargetPuzzle();
    // Create a simple jammed state by adding an odd loop puzzle
    const loopPuzzle: DailyPuzzle = {
      ...puzzle,
      bearings: [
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
      ],
      tray: { B12: 3, B24: 2, S24: 0, C24_12: 0 },
    };
    const jammed: Placements = { J1: 'B24', J2: 'B12', J3: 'B12', J4: 'B12' };
    expect(solveMovement(loopPuzzle, { initialPlacements: jammed })).toBeNull();
  });

  it('returns solved state immediately when initialPlacements already satisfy all targets', () => {
    const puzzle = buildCraftedTwoTargetPuzzle();
    const res = solveMovement(puzzle, {
      initialPlacements: puzzle.optimalSolution,
    });
    expect(res).not.toBeNull();
    expect(res!.gearsUsed).toBe(4);
  });
});
