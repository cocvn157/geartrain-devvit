import type {
  ClearRecord,
  DailyPuzzle,
  DailyStatsSummary,
  InitResponse,
  LeaderboardEntry,
  LiveHint,
  Placements,
  SubmitClearResponse,
} from '../shared/types.js';
import { buildShareCard, computeMedalTier } from '../shared/engine.js';
import { computeLiveHint } from '../shared/solver.js';
import {
  generateDailyPuzzle,
  getPrevUtcDateKey,
  getUtcDateKey,
  hashString32,
  mulberry32,
} from '../shared/generator.js';

const STORAGE_PREFIX = 'geartrain:v1';

interface LocalStore {
  streak: number;
  lastSolved: string | null;
  clears: Record<string, ClearRecord>;
}

const GUILD_WATCHMAKERS = [
  'geneva_caliber',
  'escapement_k4',
  'blued_pinion',
  'tourbillon_ch',
  'ruby_arbor',
  'chronometer_09',
  'breguet_coil',
  'mainspring_v2',
] as const;

function loadLocalStore(): LocalStore {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}:store`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalStore>;
      return {
        streak: typeof parsed.streak === 'number' ? parsed.streak : 0,
        lastSolved:
          typeof parsed.lastSolved === 'string' ? parsed.lastSolved : null,
        clears:
          parsed.clears && typeof parsed.clears === 'object'
            ? parsed.clears
            : {},
      };
    }
  } catch {
    // Ignore restricted storage environments
  }
  return { streak: 0, lastSolved: null, clears: {} };
}

function saveLocalStore(store: LocalStore): void {
  try {
    window.localStorage.setItem(
      `${STORAGE_PREFIX}:store`,
      JSON.stringify(store)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getLocalArchiveClears(): Record<string, ClearRecord> {
  return loadLocalStore().clears;
}

function buildStandaloneGuild(
  dateKey: string,
  puzzle: DailyPuzzle,
  userRecord: ClearRecord | null
): { stats: DailyStatsSummary; leaderboard: LeaderboardEntry[] } {
  const rng = mulberry32(hashString32(`geartrain:guild:${dateKey}`));
  const baseTotal = 42 + Math.floor(rng() * 58);
  const goldRatio = 0.36 + rng() * 0.14;
  const silverRatio = 0.38 + rng() * 0.1;

  let goldClears = Math.max(8, Math.round(baseTotal * goldRatio));
  let silverClears = Math.max(10, Math.round(baseTotal * silverRatio));
  let bronzeClears = Math.max(4, baseTotal - goldClears - silverClears);
  let totalClears = goldClears + silverClears + bronzeClears;

  let totalGearsSum =
    goldClears * puzzle.par +
    silverClears * (puzzle.par + 1) +
    bronzeClears * (puzzle.par + 2);

  const offset = Math.floor(rng() * GUILD_WATCHMAKERS.length);
  const leaderboard: LeaderboardEntry[] = [];
  const deltas = [0, 0, 0, 1, 1];
  for (let i = 0; i < 5; i++) {
    const username =
      GUILD_WATCHMAKERS[(offset + i) % GUILD_WATCHMAKERS.length];
    const gearsUsed = puzzle.par + deltas[i];
    const jamsEncountered = i >= 3 ? 1 : 0;
    const elapsedSec = 22 + i * 11 + Math.floor(rng() * 12);
    const hintsUsed = i === 4 ? 1 : 0;
    const streak = 2 + Math.floor(rng() * 14);
    leaderboard.push({
      username,
      gearsUsed,
      jamsEncountered,
      elapsedSec,
      hintsUsed,
      streak,
      tier: computeMedalTier(gearsUsed, puzzle.par),
    });
  }

  if (userRecord) {
    totalClears += 1;
    totalGearsSum += userRecord.gearsUsed;
    if (userRecord.tier === 'Gold') goldClears += 1;
    else if (userRecord.tier === 'Silver') silverClears += 1;
    else bronzeClears += 1;

    leaderboard.push({
      username: 'you (local)',
      gearsUsed: userRecord.gearsUsed,
      jamsEncountered: userRecord.jamsEncountered,
      elapsedSec: userRecord.elapsedSec,
      hintsUsed: userRecord.hintsUsed,
      streak: userRecord.streak,
      tier: userRecord.tier,
      isCurrentUser: true,
    });
  }

  leaderboard.sort(
    (a, b) =>
      a.gearsUsed - b.gearsUsed ||
      a.hintsUsed - b.hintsUsed ||
      a.jamsEncountered - b.jamsEncountered ||
      a.elapsedSec - b.elapsedSec
  );

  return {
    stats: {
      dateKey,
      par: puzzle.par,
      totalClears,
      goldClears,
      silverClears,
      bronzeClears,
      totalGearsSum: Math.round(totalGearsSum),
      avgGears: Number((totalGearsSum / Math.max(1, totalClears)).toFixed(1)),
      isSynthetic: true,
    },
    leaderboard: leaderboard.slice(0, 6),
  };
}

function shouldCallDevvitApi(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  if (host.endsWith('github.io')) return false;
  if (
    host.includes('devvit') ||
    host.includes('reddit') ||
    window.parent !== window
  ) {
    return true;
  }
  if (new URLSearchParams(window.location.search).get('api') === '1') {
    return true;
  }
  return false;
}

export async function fetchDailySession(
  dateKey?: string
): Promise<InitResponse> {
  const todayKey = getUtcDateKey();
  const targetDate = dateKey || todayKey;

  if (shouldCallDevvitApi()) {
    try {
      const res = await fetch(
        `/api/init?date=${encodeURIComponent(targetDate)}`,
        {
          headers: { Accept: 'application/json' },
        }
      );
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as InitResponse;
        if (data && data.puzzle && Array.isArray(data.puzzle.bearings)) {
          return data;
        }
      }
    } catch {
      // Fall back cleanly to deterministic standalone mode
    }
  }

  const puzzle = generateDailyPuzzle(targetDate);
  const store = loadLocalStore();
  const prevDay = getPrevUtcDateKey(todayKey, 1);
  let activeStreak = store.streak;
  if (
    store.lastSolved &&
    store.lastSolved !== todayKey &&
    store.lastSolved !== prevDay
  ) {
    activeStreak = 0;
  }
  const existing = store.clears[targetDate] || null;
  const guild = buildStandaloneGuild(targetDate, puzzle, existing);

  return {
    mode: 'standalone',
    username: 'you (local)',
    dateKey: targetDate,
    todayKey,
    puzzle,
    streak: activeStreak,
    todayResult: existing,
    leaderboard: guild.leaderboard,
    stats: guild.stats,
  };
}

export async function requestLiveHint(params: {
  mode: 'devvit' | 'standalone';
  puzzle: DailyPuzzle;
  placements: Placements;
}): Promise<LiveHint | null> {
  const { mode, puzzle, placements } = params;
  if (mode === 'devvit') {
    try {
      const res = await fetch('/api/hint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateKey: puzzle.mode === 'daily' ? puzzle.dateKey : undefined,
          practiceIndex:
            puzzle.mode === 'practice' ? puzzle.puzzleNumber : undefined,
          placements,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; hint?: LiveHint };
        if (data.ok && data.hint) return data.hint;
      }
    } catch {
      // Fall back to shared client-side exact BFS solver
    }
  }
  return computeLiveHint(puzzle, placements);
}

export async function submitDailyClear(params: {
  mode: 'devvit' | 'standalone';
  puzzle: DailyPuzzle;
  placements: Placements;
  gearsUsed: number;
  jamsEncountered: number;
  elapsedSec: number;
  hintsUsed: number;
}): Promise<SubmitClearResponse> {
  const {
    mode,
    puzzle,
    placements,
    gearsUsed,
    jamsEncountered,
    elapsedSec,
    hintsUsed,
  } = params;

  if (mode === 'devvit' && puzzle.mode === 'daily') {
    try {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateKey: puzzle.dateKey,
          placements,
          jamsEncountered,
          elapsedSec,
          hintsUsed,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as SubmitClearResponse;
        if (data && data.ok) {
          const store = loadLocalStore();
          store.clears[puzzle.dateKey] = {
            gearsUsed,
            jamsEncountered,
            elapsedSec,
            hintsUsed,
            streak: data.streak,
            tier: data.tier,
            solvedAt: new Date().toISOString(),
          };
          store.streak = data.streak;
          if (puzzle.dateKey === getUtcDateKey()) {
            store.lastSolved = puzzle.dateKey;
          }
          saveLocalStore(store);
          return data;
        }
      }
    } catch {
      // Fall through to local persistence
    }
  }

  const todayKey = getUtcDateKey();
  const store = loadLocalStore();
  const safeGears = Math.max(puzzle.par, Math.floor(gearsUsed));
  const safeJams = Math.max(0, Math.floor(jamsEncountered));
  const safeElapsed = Math.max(1, Math.floor(elapsedSec));
  const safeHints = Math.max(0, Math.floor(hintsUsed));
  const tier = computeMedalTier(safeGears, puzzle.par);

  let streak = store.streak;
  if (puzzle.mode === 'daily') {
    const already = Boolean(store.clears[puzzle.dateKey]);
    if (!already && puzzle.dateKey === todayKey) {
      const prevDay = getPrevUtcDateKey(todayKey, 1);
      streak = store.lastSolved === prevDay ? store.streak + 1 : 1;
      store.streak = streak;
      store.lastSolved = todayKey;
    }
    const record: ClearRecord = {
      gearsUsed: safeGears,
      jamsEncountered: safeJams,
      elapsedSec: safeElapsed,
      hintsUsed: safeHints,
      streak,
      tier,
      solvedAt: new Date().toISOString(),
    };
    const prev = store.clears[puzzle.dateKey];
    if (!prev || record.gearsUsed < prev.gearsUsed) {
      store.clears[puzzle.dateKey] = record;
    }
    saveLocalStore(store);
  }

  const shareCard = buildShareCard({
    puzzle,
    gearsUsed: safeGears,
    jamsEncountered: safeJams,
    elapsedSec: safeElapsed,
    hintsUsed: safeHints,
    streak,
  });

  const stored =
    puzzle.mode === 'daily' ? store.clears[puzzle.dateKey] || null : null;
  const guild = buildStandaloneGuild(puzzle.dateKey, puzzle, stored);

  return {
    ok: true,
    streak,
    tier,
    shareCard,
    leaderboard: guild.leaderboard,
    stats: guild.stats,
  };
}

export async function postShareComment(
  shareCard: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch('/api/share-comment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shareCard }),
    });
    if (res.ok) return { ok: true };
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return {
      ok: false,
      error: body.error || 'Unable to post comment outside Reddit',
    };
  } catch {
    return {
      ok: false,
      error: 'Reddit comment posting is active inside Devvit posts',
    };
  }
}
