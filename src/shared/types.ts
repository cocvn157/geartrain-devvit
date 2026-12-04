import type { Rational } from './rational.js';

export const PLATE_WIDTH = 12;
export const PLATE_HEIGHT = 8;

export type Plane = 'lower' | 'upper';

export type GearKind = 'B12' | 'B24' | 'S24' | 'C24_12';

export const GEAR_KINDS: readonly GearKind[] = ['B12', 'B24', 'S24', 'C24_12'];

export type ToothCount = 12 | 24 | 36;
export type GridRadius = 1 | 2 | 3;

export interface LayerSpec {
  readonly teeth: ToothCount;
  readonly radius: GridRadius;
}

export interface GearSpec {
  readonly kind: GearKind;
  readonly shortcut: '1' | '2' | '3' | '4';
  readonly name: string;
  readonly shortLabel: string;
  readonly planeLabel: string;
  readonly roleNote: string;
  readonly lower: LayerSpec | null;
  readonly upper: LayerSpec | null;
  readonly outerRadius: GridRadius;
}

export const GEAR_SPECS: Readonly<Record<GearKind, GearSpec>> = {
  B12: {
    kind: 'B12',
    shortcut: '1',
    name: '12T Brass Pinion',
    shortLabel: '12T Brass',
    planeLabel: 'Lower plate',
    roleNote: 'r=1 · flips direction',
    lower: { teeth: 12, radius: 1 },
    upper: null,
    outerRadius: 1,
  },
  B24: {
    kind: 'B24',
    shortcut: '2',
    name: '24T Brass Wheel',
    shortLabel: '24T Brass',
    planeLabel: 'Lower plate',
    roleNote: 'r=2 · mainplate span',
    lower: { teeth: 24, radius: 2 },
    upper: null,
    outerRadius: 2,
  },
  S24: {
    kind: 'S24',
    shortcut: '3',
    name: '24T Steel Bridge',
    shortLabel: '24T Steel',
    planeLabel: 'Upper bridge',
    roleNote: 'r=2 · clears brass rim',
    lower: null,
    upper: { teeth: 24, radius: 2 },
    outerRadius: 2,
  },
  C24_12: {
    kind: 'C24_12',
    shortcut: '4',
    name: '24/12 Coaxial Step',
    shortLabel: '24/12 Coax',
    planeLabel: 'Dual plane',
    roleNote: 'Brass→Steel ÷2 · reverse ×2',
    lower: { teeth: 24, radius: 2 },
    upper: { teeth: 12, radius: 1 },
    outerRadius: 2,
  },
};

export interface JewelBearing {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly role: 'drive' | 'target' | 'open';
  readonly fixedLower: LayerSpec | null;
  readonly fixedUpper: LayerSpec | null;
  readonly driveRpm?: Rational;
  readonly targetRpm?: Rational;
  readonly label: string;
}

export type TrayStock = Record<GearKind, number>;

export type Placements = Record<string, GearKind>;

export interface MeshLink {
  readonly fromId: string;
  readonly toId: string;
  readonly plane: Plane;
  readonly powered: boolean;
}

export type ConflictReason = 'lower-tooth' | 'upper-tooth' | 'arbor';

export interface ClearanceConflict {
  readonly jewelA: string;
  readonly jewelB: string;
  readonly reason: ConflictReason;
}

export interface JamConflict {
  readonly fromId: string;
  readonly toId: string;
  readonly plane: Plane;
  readonly existingRpm: Rational;
  readonly conflictingRpm: Rational;
}

export interface TargetStatus {
  readonly jewelId: string;
  readonly label: string;
  readonly plane: Plane;
  readonly teeth: ToothCount;
  readonly requiredRpm: Rational;
  readonly currentRpm: Rational | null;
  readonly satisfied: boolean;
  readonly jammed: boolean;
}

export interface MovementEvaluation {
  readonly meshLinks: readonly MeshLink[];
  readonly clearanceConflicts: readonly ClearanceConflict[];
  readonly jamConflicts: readonly JamConflict[];
  readonly jammed: boolean;
  readonly jammedJewelIds: readonly string[];
  /** Rational velocity reached by BFS (null if unpowered) */
  readonly computedRpm: Readonly<Record<string, Rational>>;
  /** Effective live spinning velocity (zeroed out on jammed train) */
  readonly liveRpm: Readonly<Record<string, Rational>>;
  readonly targets: readonly TargetStatus[];
  readonly gearsUsed: number;
  readonly trayOverBudget: boolean;
  readonly solved: boolean;
}

export interface DailyPuzzle {
  readonly id: string;
  readonly mode: 'daily' | 'practice';
  readonly dateKey: string;
  readonly puzzleNumber: number;
  readonly caliberName: string;
  readonly plateWidth: number;
  readonly plateHeight: number;
  readonly bearings: readonly JewelBearing[];
  readonly tray: TrayStock;
  readonly par: number;
  readonly optimalSolution: Placements;
}

export interface SolverSolution {
  readonly gearsUsed: number;
  readonly placements: Placements;
}

export interface LiveHint {
  readonly action: 'place' | 'remove';
  readonly jewelId: string;
  readonly gearKind: GearKind;
  readonly remainingSteps: number;
  readonly reason: string;
}

export type MedalTier = 'Gold' | 'Silver' | 'Bronze';

export interface ClearRecord {
  readonly gearsUsed: number;
  readonly jamsEncountered: number;
  readonly elapsedSec: number;
  readonly hintsUsed: number;
  readonly streak: number;
  readonly tier: MedalTier;
  readonly solvedAt: string;
}

export interface LeaderboardEntry {
  readonly username: string;
  readonly gearsUsed: number;
  readonly jamsEncountered: number;
  readonly elapsedSec: number;
  readonly hintsUsed: number;
  readonly streak: number;
  readonly tier: MedalTier;
  readonly isCurrentUser?: boolean;
}

export interface DailyStatsSummary {
  readonly dateKey: string;
  readonly par: number;
  totalClears: number;
  goldClears: number;
  silverClears: number;
  bronzeClears: number;
  totalGearsSum: number;
  avgGears: number;
  readonly isSynthetic?: boolean;
}

export interface InitResponse {
  readonly mode: 'devvit' | 'standalone';
  readonly username: string;
  readonly dateKey: string;
  readonly todayKey: string;
  readonly puzzle: DailyPuzzle;
  readonly streak: number;
  readonly todayResult: ClearRecord | null;
  readonly leaderboard: readonly LeaderboardEntry[];
  readonly stats: DailyStatsSummary;
}

export interface SubmitClearResponse {
  readonly ok: boolean;
  readonly streak: number;
  readonly tier: MedalTier;
  readonly shareCard: string;
  readonly leaderboard: readonly LeaderboardEntry[];
  readonly stats: DailyStatsSummary;
}
