import { describe, expect, it } from 'vitest';
import { evaluateMovement } from '../src/shared/engine.js';
import {
  generateDailyPuzzle,
  generatePracticePuzzle,
  getPrevUtcDateKey,
  getPuzzleNumber,
  getUtcDateKey,
  hashString32,
  mulberry32,
} from '../src/shared/generator.js';
import { computeLiveHint, solveMovement } from '../src/shared/solver.js';
import type { Placements } from '../src/shared/types.js';

describe('Deterministic 60-day UTC generator and stress verification', () => {
  it('produces identical deterministic PRNG and date key sequences', () => {
    const r1 = mulberry32(hashString32('geartrain:seed'));
    const r2 = mulberry32(hashString32('geartrain:seed'));
    for (let i = 0; i < 10; i++) {
      expect(r1()).toBe(r2());
    }
    expect(getUtcDateKey(new Date(Date.UTC(2026, 11, 4)))).toBe('2026-12-04');
    expect(getPrevUtcDateKey('2026-12-01', 1)).toBe('2026-11-30');
    expect(getPuzzleNumber('2026-11-01')).toBe(1);
    expect(getPuzzleNumber('2026-12-04')).toBe(34);
  });

  it('generates identical daily movement on repeated calls for the same UTC date', () => {
    const a = generateDailyPuzzle('2026-12-04');
    const b = generateDailyPuzzle('2026-12-04');
    expect(a).toEqual(b);
  });

  it('passes 60-day consecutive UTC stress sweep with 100% solver-certified par in [4, 6]', () => {
    const startMs = Date.UTC(2026, 10, 5); // 2026-11-05 -> 60 consecutive days
    const seenSignatures = new Set<string>();
    const parHistogram: Record<number, number> = { 4: 0, 5: 0, 6: 0 };

    for (let day = 0; day < 60; day++) {
      const dateKey = getUtcDateKey(new Date(startMs + day * 86400000));
      const puzzle = generateDailyPuzzle(dateKey);

      // 1. Structural watchplate guarantees
      expect(puzzle.bearings.length).toBeGreaterThanOrEqual(10);
      expect(puzzle.bearings.length).toBeLessThanOrEqual(12);
      const drives = puzzle.bearings.filter((b) => b.role === 'drive');
      const targets = puzzle.bearings.filter((b) => b.role === 'target');
      expect(drives).toHaveLength(1);
      expect(targets).toHaveLength(2);

      // 2. Tray size 6..8
      const trayTotal =
        puzzle.tray.B12 +
        puzzle.tray.B24 +
        puzzle.tray.S24 +
        puzzle.tray.C24_12;
      expect(trayTotal).toBeGreaterThanOrEqual(6);
      expect(trayTotal).toBeLessThanOrEqual(8);

      // 3. Exact par in [4, 6] and non-trivial targets
      expect(puzzle.par).toBeGreaterThanOrEqual(4);
      expect(puzzle.par).toBeLessThanOrEqual(6);
      parHistogram[puzzle.par] = (parHistogram[puzzle.par] || 0) + 1;

      const t1 = targets[0].targetRpm!;
      const t2 = targets[1].targetRpm!;
      expect(t1.den).toBe(1);
      expect(t2.den).toBe(1);
      expect(Math.abs(t1.num) !== 60 || Math.abs(t2.num) !== 60).toBe(true);
      expect(t1.num !== t2.num).toBe(true);

      // 4. Optimal solution solves cleanly with zero jams and uses coaxial gearing
      const ev = evaluateMovement(puzzle, puzzle.optimalSolution);
      expect(ev.solved).toBe(true);
      expect(ev.jammed).toBe(false);
      expect(ev.clearanceConflicts).toHaveLength(0);
      expect(ev.gearsUsed).toBe(puzzle.par);
      expect(Object.values(puzzle.optimalSolution)).toContain('C24_12');

      // 5. Verify no shorter solution exists than stamped par
      const verified = solveMovement(puzzle, { maxExtraGears: puzzle.par });
      expect(verified).not.toBeNull();
      expect(verified!.gearsUsed).toBe(puzzle.par);

      const sig = puzzle.bearings
        .map((b) => `${b.id}@${b.x},${b.y}:${b.role}`)
        .join(';');
      seenSignatures.add(sig);
    }

    // Ensure rich variety across 60 consecutive days
    expect(seenSignatures.size).toBeGreaterThanOrEqual(50);
    expect(parHistogram[4] + parHistogram[5] + parHistogram[6]).toBe(60);
  });

  it('converges to solved Gold Par via live hints across sample daily and practice movements', () => {
    const samples = [
      generateDailyPuzzle('2026-12-04'),
      generateDailyPuzzle('2026-12-05'),
      generateDailyPuzzle('2026-12-06'),
      generatePracticePuzzle(1),
      generatePracticePuzzle(2),
      generatePracticePuzzle(3),
    ];

    for (const puzzle of samples) {
      const board: Placements = {};
      for (let step = 0; step < 12; step++) {
        if (evaluateMovement(puzzle, board).solved) break;
        const hint = computeLiveHint(puzzle, board);
        expect(hint).not.toBeNull();
        if (hint!.action === 'place') {
          board[hint!.jewelId] = hint!.gearKind;
        } else {
          delete board[hint!.jewelId];
        }
      }
      const ev = evaluateMovement(puzzle, board);
      expect(ev.solved).toBe(true);
      expect(ev.gearsUsed).toBe(puzzle.par);
    }
  });

  it('synthesizes 15 consecutive practice calibers with integer grid coordinates and clean jewel separation', () => {
    const calibers = new Set<string>();
    for (let i = 1; i <= 15; i++) {
      const p = generatePracticePuzzle(i);
      expect(p.mode).toBe('practice');
      expect(p.puzzleNumber).toBe(i);
      expect(p.par).toBeGreaterThanOrEqual(4);
      expect(p.par).toBeLessThanOrEqual(6);
      expect(p.bearings.length).toBeGreaterThanOrEqual(10);
      expect(p.bearings.length).toBeLessThanOrEqual(12);

      // Verify exact integer plate bounds and pairwise separation >= 2 units (distSq >= 4)
      for (let a = 0; a < p.bearings.length; a++) {
        const ba = p.bearings[a];
        expect(Number.isInteger(ba.x)).toBe(true);
        expect(Number.isInteger(ba.y)).toBe(true);
        expect(ba.x).toBeGreaterThanOrEqual(1);
        expect(ba.x).toBeLessThanOrEqual(11);
        expect(ba.y).toBeGreaterThanOrEqual(1);
        expect(ba.y).toBeLessThanOrEqual(7);
        for (let b = a + 1; b < p.bearings.length; b++) {
          const bb = p.bearings[b];
          const d2 = (ba.x - bb.x) ** 2 + (ba.y - bb.y) ** 2;
          expect(d2).toBeGreaterThanOrEqual(4);
        }
      }

      const ev = evaluateMovement(p, p.optimalSolution);
      expect(ev.solved).toBe(true);
      expect(ev.jammed).toBe(false);
      calibers.add(p.bearings.map((b) => `${b.x},${b.y}`).join('|'));
    }
    expect(calibers.size).toBeGreaterThanOrEqual(14);
  });

  it('handles UTC leap-year and year-boundary date stepping accurately', () => {
    expect(getPrevUtcDateKey('2028-03-01', 1)).toBe('2028-02-29');
    expect(getPrevUtcDateKey('2027-01-01', 1)).toBe('2026-12-31');
    expect(getPrevUtcDateKey('2026-12-04', 6)).toBe('2026-11-28');
  });

  it('produces strictly monotonic puzzle numbers for consecutive dates after epoch', () => {
    const n1 = getPuzzleNumber('2026-12-01');
    const n2 = getPuzzleNumber('2026-12-02');
    const n3 = getPuzzleNumber('2026-12-03');
    expect(n2).toBe(n1 + 1);
    expect(n3).toBe(n2 + 1);
  });

  it('generates valid drive bearing with exact +60 RPM CW mainspring torque across daily puzzles', () => {
    const dates = ['2026-12-04', '2026-12-09', '2026-12-15', '2026-12-25'];
    for (const d of dates) {
      const p = generateDailyPuzzle(d);
      const drive = p.bearings.find((b) => b.role === 'drive');
      expect(drive).toBeDefined();
      expect(drive!.driveRpm).toEqual({ num: 60, den: 1 });
      expect(drive!.fixedLower !== null || drive!.fixedUpper !== null).toBe(true);
    }
  });

  it('generates distinct open jewel IDs J1..Jk with valid label metadata', () => {
    const p = generateDailyPuzzle('2026-12-04');
    const open = p.bearings.filter((b) => b.role === 'open');
    expect(open.length).toBeGreaterThanOrEqual(7);
    const ids = new Set(open.map((o) => o.id));
    expect(ids.size).toBe(open.length);
    for (let i = 0; i < open.length; i++) {
      expect(open[i].id).toBe(`J${i + 1}`);
    }
  });

  it('generates varied caliber names across consecutive UTC dates', () => {
    const names = new Set<string>();
    for (let day = 1; day <= 20; day++) {
      const d = `2026-12-${String(day).padStart(2, '0')}`;
      names.add(generateDailyPuzzle(d).caliberName);
    }
    expect(names.size).toBeGreaterThanOrEqual(8);
  });

  it('never generates an empty board that is already solved', () => {
    for (let day = 1; day <= 15; day++) {
      const d = `2026-12-${String(day).padStart(2, '0')}`;
      const p = generateDailyPuzzle(d);
      expect(evaluateMovement(p, {}).solved).toBe(false);
    }
  });

  it('clamps non-positive practice indices cleanly to Caliber #1', () => {
    const p0 = generatePracticePuzzle(0);
    const pNeg = generatePracticePuzzle(-5);
    const p1 = generatePracticePuzzle(1);
    expect(p0).toEqual(p1);
    expect(pNeg).toEqual(p1);
  });
});
