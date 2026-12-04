import express from 'express';
import {
  GEAR_KINDS,
  type DailyStatsSummary,
  type GearKind,
  type LeaderboardEntry,
  type Placements,
} from '../shared/types.js';
import {
  buildShareCard,
  computeMedalTier,
  evaluateMovement,
} from '../shared/engine.js';
import { computeLiveHint } from '../shared/solver.js';
import {
  generateDailyPuzzle,
  generatePracticePuzzle,
  getPrevUtcDateKey,
  getUtcDateKey,
} from '../shared/generator.js';

export interface RedisLike {
  get(key: string): Promise<string | undefined | null>;
  set(key: string, value: string): Promise<unknown>;
}

export interface RedditLike {
  getCurrentUser(): Promise<{ username?: string } | null | undefined>;
  setUserFlair(opts: {
    subredditName: string;
    username: string;
    text: string;
  }): Promise<unknown>;
  submitComment(opts: {
    id: `t1_${string}` | `t3_${string}`;
    text: string;
  }): Promise<unknown>;
  submitCustomPost(opts: {
    subredditName: string;
    title: string;
    entry: string;
  }): Promise<{ id: string; url?: string }>;
}

export interface ContextLike {
  subredditName?: string;
  postId?: string;
}

export interface ServerDeps {
  redis: RedisLike;
  reddit: RedditLike;
  context: ContextLike;
}

const VALID_GEARS: ReadonlySet<string> = new Set(GEAR_KINDS);

export function isValidDateKey(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [y, m, d] = raw.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

export function sanitizePlacements(
  raw: unknown,
  allowedOpenIds: ReadonlySet<string>
): Placements | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Placements = {};
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > allowedOpenIds.size) return null;

  for (const [jewelId, kind] of entries) {
    if (!allowedOpenIds.has(jewelId)) return null;
    if (typeof kind !== 'string' || !VALID_GEARS.has(kind)) return null;
    out[jewelId] = kind as GearKind;
  }
  return out;
}

function emptyStats(dateKey: string, par: number): DailyStatsSummary {
  return {
    dateKey,
    par,
    totalClears: 0,
    goldClears: 0,
    silverClears: 0,
    bronzeClears: 0,
    totalGearsSum: 0,
    avgGears: 0,
  };
}

export function createApp(deps: ServerDeps) {
  const { redis, reddit, context } = deps;
  const app = express();
  app.use(express.json());

  app.get('/api/init', async (req, res) => {
    try {
      const requestedDate = req.query.date;
      const todayKey = getUtcDateKey();
      const dateKey = isValidDateKey(requestedDate) ? requestedDate : todayKey;
      const puzzle = generateDailyPuzzle(dateKey);
      const user = await reddit.getCurrentUser().catch(() => null);
      const username = user?.username || 'redditor';

      const streakKey = `geartrain:streak:${username}`;
      const lastSolvedKey = `geartrain:last_solved:${username}`;
      const solvedKey = `geartrain:solved:${dateKey}:${username}`;
      const lbKey = `geartrain:leaderboard:${dateKey}`;
      const statsKey = `geartrain:stats:${dateKey}`;

      const [streakRaw, lastSolved, solvedRaw, lbRaw, statsRaw] =
        await Promise.all([
          redis.get(streakKey),
          redis.get(lastSolvedKey),
          redis.get(solvedKey),
          redis.get(lbKey),
          redis.get(statsKey),
        ]);

      const prevDay = getPrevUtcDateKey(todayKey, 1);
      let streak = parseInt(streakRaw || '0', 10) || 0;
      if (lastSolved && lastSolved !== todayKey && lastSolved !== prevDay) {
        streak = 0;
      }

      const leaderboard: LeaderboardEntry[] = lbRaw ? JSON.parse(lbRaw) : [];
      const stats: DailyStatsSummary = statsRaw
        ? JSON.parse(statsRaw)
        : emptyStats(dateKey, puzzle.par);

      res.json({
        mode: 'devvit',
        username,
        dateKey,
        todayKey,
        puzzle,
        streak,
        todayResult: solvedRaw ? JSON.parse(solvedRaw) : null,
        leaderboard: leaderboard.slice(0, 10),
        stats,
      });
    } catch (err) {
      console.error('GET /api/init error:', err);
      res
        .status(500)
        .json({ error: 'Failed to initialize GearTrain Daily state' });
    }
  });

  app.get('/api/puzzle/:date', (req, res) => {
    try {
      const dateKey = req.params.date;
      if (!isValidDateKey(dateKey)) {
        res
          .status(400)
          .json({ error: 'Invalid date format; expected YYYY-MM-DD' });
        return;
      }
      const puzzle = generateDailyPuzzle(dateKey);
      res.json({ ok: true, puzzle });
    } catch (err) {
      console.error('GET /api/puzzle/:date error:', err);
      res.status(500).json({ error: 'Failed to load daily movement' });
    }
  });

  app.get('/api/leaderboard/:date', async (req, res) => {
    try {
      const dateKey = req.params.date;
      if (!isValidDateKey(dateKey)) {
        res
          .status(400)
          .json({ error: 'Invalid date format; expected YYYY-MM-DD' });
        return;
      }
      const puzzle = generateDailyPuzzle(dateKey);
      const lbKey = `geartrain:leaderboard:${dateKey}`;
      const statsKey = `geartrain:stats:${dateKey}`;

      const [lbRaw, statsRaw] = await Promise.all([
        redis.get(lbKey),
        redis.get(statsKey),
      ]);
      const leaderboard: LeaderboardEntry[] = lbRaw ? JSON.parse(lbRaw) : [];
      const stats: DailyStatsSummary = statsRaw
        ? JSON.parse(statsRaw)
        : emptyStats(dateKey, puzzle.par);

      res.json({
        dateKey,
        puzzleNumber: puzzle.puzzleNumber,
        par: puzzle.par,
        stats,
        leaderboard: leaderboard.slice(0, 10),
      });
    } catch (err) {
      console.error('GET /api/leaderboard/:date error:', err);
      res.status(500).json({ error: 'Failed to load daily standings' });
    }
  });

  app.post('/api/hint', (req, res) => {
    try {
      const {
        dateKey: requestedDate,
        practiceIndex,
        placements: rawPlacements,
      } = req.body as {
        dateKey?: unknown;
        practiceIndex?: unknown;
        placements?: unknown;
      };

      const puzzle =
        typeof practiceIndex === 'number' &&
        Number.isInteger(practiceIndex) &&
        practiceIndex >= 1 &&
        practiceIndex <= 500
          ? generatePracticePuzzle(practiceIndex)
          : generateDailyPuzzle(
              isValidDateKey(requestedDate) ? requestedDate : getUtcDateKey()
            );

      const openIds = new Set(
        puzzle.bearings.filter((b) => b.role === 'open').map((b) => b.id)
      );
      const placements = sanitizePlacements(rawPlacements, openIds);
      if (!placements) {
        res
          .status(400)
          .json({ error: 'Invalid gear placement map for hint computation' });
        return;
      }

      const hint = computeLiveHint(puzzle, placements);
      if (!hint) {
        res.status(422).json({
          error: 'Movement is already synchronized or has no available hint',
        });
        return;
      }
      res.json({ ok: true, hint });
    } catch (err) {
      console.error('POST /api/hint error:', err);
      res.status(500).json({ error: 'Failed to compute live movement hint' });
    }
  });

  app.post('/api/submit', async (req, res) => {
    try {
      const {
        dateKey: requestedDate,
        placements: rawPlacements,
        jamsEncountered,
        elapsedSec,
        hintsUsed,
      } = req.body as {
        dateKey?: unknown;
        placements?: unknown;
        jamsEncountered?: unknown;
        elapsedSec?: unknown;
        hintsUsed?: unknown;
      };

      const todayKey = getUtcDateKey();
      const dateKey = isValidDateKey(requestedDate) ? requestedDate : todayKey;
      const puzzle = generateDailyPuzzle(dateKey);
      const openIds = new Set(
        puzzle.bearings.filter((b) => b.role === 'open').map((b) => b.id)
      );

      const placements = sanitizePlacements(rawPlacements, openIds);
      if (!placements) {
        res.status(400).json({ error: 'Invalid movement placement payload' });
        return;
      }

      const evaluation = evaluateMovement(puzzle, placements);
      if (evaluation.clearanceConflicts.length > 0) {
        res
          .status(400)
          .json({ error: 'Submitted movement contains gear clearance conflicts' });
        return;
      }
      if (evaluation.jammed) {
        res
          .status(400)
          .json({ error: 'Submitted gear train has a mechanical jam' });
        return;
      }
      if (evaluation.trayOverBudget) {
        res
          .status(400)
          .json({ error: 'Submitted gears exceed the watchmaker tray stock' });
        return;
      }
      if (!evaluation.solved) {
        res.status(400).json({
          error: 'Target escapements do not match required RPM and direction',
        });
        return;
      }

      const user = await reddit.getCurrentUser().catch(() => null);
      const username = user?.username || 'redditor';

      const streakKey = `geartrain:streak:${username}`;
      const lastSolvedKey = `geartrain:last_solved:${username}`;
      const solvedKey = `geartrain:solved:${dateKey}:${username}`;
      const lbKey = `geartrain:leaderboard:${dateKey}`;
      const statsKey = `geartrain:stats:${dateKey}`;

      const [alreadySolved, lastSolved, streakRaw, lbRaw, statsRaw] =
        await Promise.all([
          redis.get(solvedKey),
          redis.get(lastSolvedKey),
          redis.get(streakKey),
          redis.get(lbKey),
          redis.get(statsKey),
        ]);

      let streak = parseInt(streakRaw || '0', 10) || 0;
      if (!alreadySolved && dateKey === todayKey) {
        const prevDay = getPrevUtcDateKey(dateKey, 1);
        streak = lastSolved === prevDay ? streak + 1 : 1;
        await Promise.all([
          redis.set(streakKey, String(streak)),
          redis.set(lastSolvedKey, dateKey),
        ]);
      }

      const gearsUsed = Math.max(puzzle.par, evaluation.gearsUsed);
      const safeJams = Math.max(0, Math.floor(Number(jamsEncountered) || 0));
      const safeElapsed = Math.max(1, Math.floor(Number(elapsedSec) || 1));
      const safeHints = Math.max(0, Math.floor(Number(hintsUsed) || 0));
      const tier = computeMedalTier(gearsUsed, puzzle.par);

      const resultRecord = {
        gearsUsed,
        jamsEncountered: safeJams,
        elapsedSec: safeElapsed,
        hintsUsed: safeHints,
        streak,
        tier,
        solvedAt: new Date().toISOString(),
      };

      const stats: DailyStatsSummary = statsRaw
        ? JSON.parse(statsRaw)
        : emptyStats(dateKey, puzzle.par);

      if (!alreadySolved) {
        await redis.set(solvedKey, JSON.stringify(resultRecord));
        stats.totalClears += 1;
        stats.totalGearsSum += gearsUsed;
        stats.avgGears = Number(
          (stats.totalGearsSum / stats.totalClears).toFixed(2)
        );
        if (tier === 'Gold') stats.goldClears += 1;
        else if (tier === 'Silver') stats.silverClears += 1;
        else stats.bronzeClears += 1;
        await redis.set(statsKey, JSON.stringify(stats));
      }

      const leaderboard: LeaderboardEntry[] = lbRaw ? JSON.parse(lbRaw) : [];
      const existingIdx = leaderboard.findIndex((e) => e.username === username);
      const entry: LeaderboardEntry = {
        username,
        gearsUsed,
        jamsEncountered: safeJams,
        elapsedSec: safeElapsed,
        hintsUsed: safeHints,
        streak,
        tier,
      };

      if (existingIdx >= 0) {
        const prev = leaderboard[existingIdx];
        const better =
          entry.gearsUsed < prev.gearsUsed ||
          (entry.gearsUsed === prev.gearsUsed &&
            entry.hintsUsed < prev.hintsUsed) ||
          (entry.gearsUsed === prev.gearsUsed &&
            entry.hintsUsed === prev.hintsUsed &&
            entry.jamsEncountered < prev.jamsEncountered) ||
          (entry.gearsUsed === prev.gearsUsed &&
            entry.hintsUsed === prev.hintsUsed &&
            entry.jamsEncountered === prev.jamsEncountered &&
            entry.elapsedSec < prev.elapsedSec);
        if (better) {
          leaderboard[existingIdx] = entry;
        }
      } else {
        leaderboard.push(entry);
      }

      leaderboard.sort(
        (a, b) =>
          a.gearsUsed - b.gearsUsed ||
          a.hintsUsed - b.hintsUsed ||
          a.jamsEncountered - b.jamsEncountered ||
          a.elapsedSec - b.elapsedSec
      );
      await redis.set(lbKey, JSON.stringify(leaderboard.slice(0, 50)));

      if (context.subredditName && username !== 'redditor') {
        await reddit
          .setUserFlair({
            subredditName: context.subredditName,
            username,
            text: `${streak}d GearTrain Streak`,
          })
          .catch(() => {});
      }

      const shareCard = buildShareCard({
        puzzle,
        gearsUsed,
        jamsEncountered: safeJams,
        elapsedSec: safeElapsed,
        hintsUsed: safeHints,
        streak,
      });

      res.json({
        ok: true,
        streak,
        tier,
        shareCard,
        leaderboard: leaderboard.slice(0, 10),
        stats,
      });
    } catch (err) {
      console.error('POST /api/submit error:', err);
      res.status(500).json({ error: 'Failed to record movement completion' });
    }
  });

  app.post('/api/share-comment', async (req, res) => {
    try {
      const { shareCard } = req.body as { shareCard?: string };
      if (!shareCard || !context.postId) {
        res.status(400).json({ error: 'Missing shareCard or postId' });
        return;
      }
      if (
        !context.postId.startsWith('t1_') &&
        !context.postId.startsWith('t3_')
      ) {
        res.status(400).json({ error: 'Invalid postId prefix' });
        return;
      }
      await reddit.submitComment({
        id: context.postId as `t1_${string}` | `t3_${string}`,
        text: shareCard,
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('POST /api/share-comment error:', err);
      res.status(500).json({ error: 'Failed to post Reddit comment' });
    }
  });

  async function createGearTrainPost() {
    const dateKey = getUtcDateKey();
    const daily = generateDailyPuzzle(dateKey);
    return reddit.submitCustomPost({
      subredditName: context.subredditName || '',
      title: `GearTrain #${daily.puzzleNumber} — Daily Horology Gear-Mesh Puzzle (${dateKey})`,
      entry: 'default',
    });
  }

  app.post('/internal/on-app-install', async (_req, res) => {
    try {
      const post = await createGearTrainPost();
      res.json({ status: 'ok', postId: post.id, url: post.url });
    } catch (err) {
      console.error('POST /internal/on-app-install error:', err);
      res
        .status(500)
        .json({ error: 'Failed to create GearTrain post on install' });
    }
  });

  app.post('/internal/menu/post-create', async (_req, res) => {
    try {
      const post = await createGearTrainPost();
      const shortId = post.id.replace(/^t3_/, '');
      res.json({
        navigateTo:
          post.url ||
          `https://reddit.com/r/${context.subredditName}/comments/${shortId}`,
      });
    } catch (err) {
      console.error('POST /internal/menu/post-create error:', err);
      res
        .status(400)
        .json({ status: 'error', message: 'Failed to create post' });
    }
  });

  return app;
}
