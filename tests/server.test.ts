import { afterEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import {
  createApp,
  isValidDateKey,
  sanitizePlacements,
  type RedisLike,
  type RedditLike,
} from '../src/server/app.js';
import { generateDailyPuzzle } from '../src/shared/generator.js';

function createMemoryRedis(): RedisLike {
  const store = new Map<string, string>();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
      return 'OK';
    },
  };
}

interface MockRedditState {
  username: string;
  flairs: Array<{ subredditName: string; username: string; text: string }>;
  comments: Array<{ id: string; text: string }>;
  posts: Array<{ subredditName: string; title: string; entry: string }>;
}

function createMockReddit(username = 'horologist_ch'): {
  reddit: RedditLike;
  state: MockRedditState;
} {
  const state: MockRedditState = {
    username,
    flairs: [],
    comments: [],
    posts: [],
  };
  const reddit: RedditLike = {
    async getCurrentUser() {
      return { username: state.username };
    },
    async setUserFlair(opts) {
      state.flairs.push(opts);
    },
    async submitComment(opts) {
      state.comments.push(opts);
    },
    async submitCustomPost(opts) {
      state.posts.push(opts);
      return {
        id: 't3_gear99',
        url: `https://reddit.com/r/${opts.subredditName}/comments/gear99`,
      };
    },
  };
  return { reddit, state };
}

let activeServer: Server | null = null;

async function startTestServer(opts?: {
  username?: string;
  subredditName?: string;
  postId?: string;
}) {
  const redis = createMemoryRedis();
  const { reddit, state } = createMockReddit(opts?.username ?? 'horologist_ch');
  const app = createApp({
    redis,
    reddit,
    context: {
      subredditName: opts?.subredditName ?? 'GearTrainDaily',
      postId: opts?.postId ?? 't3_abc123',
    },
  });

  const server = await new Promise<Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  activeServer = server;
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral port');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { baseUrl, redis, state };
}

afterEach(async () => {
  if (activeServer) {
    await new Promise<void>((resolve) => activeServer!.close(() => resolve()));
    activeServer = null;
  }
});

describe('Devvit Express + Redis server routes', () => {
  it('validates date keys and placement sanitization strictly', () => {
    expect(isValidDateKey('2026-12-04')).toBe(true);
    expect(isValidDateKey('2026-02-30')).toBe(false);
    expect(isValidDateKey('not-a-date')).toBe(false);

    const allowed = new Set(['J1', 'J2']);
    expect(sanitizePlacements({ J1: 'C24_12' }, allowed)).toEqual({
      J1: 'C24_12',
    });
    expect(sanitizePlacements({ D: 'B24' }, allowed)).toBeNull();
    expect(sanitizePlacements({ J1: 'INVALID' }, allowed)).toBeNull();
    expect(sanitizePlacements(['J1'], allowed)).toBeNull();
  });

  it('serves GET /api/init and GET /api/puzzle/:date with verified daily movement', async () => {
    const { baseUrl } = await startTestServer();
    const initRes = await fetch(`${baseUrl}/api/init?date=2026-12-04`);
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as {
      mode: string;
      username: string;
      dateKey: string;
      puzzle: { par: number; bearings: unknown[] };
      streak: number;
    };
    expect(initJson.mode).toBe('devvit');
    expect(initJson.username).toBe('horologist_ch');
    expect(initJson.dateKey).toBe('2026-12-04');
    expect(initJson.puzzle.par).toBeGreaterThanOrEqual(4);
    expect(initJson.puzzle.bearings.length).toBeGreaterThanOrEqual(10);

    const badPuzzleRes = await fetch(`${baseUrl}/api/puzzle/2026-99-99`);
    expect(badPuzzleRes.status).toBe(400);

    const okPuzzleRes = await fetch(`${baseUrl}/api/puzzle/2026-12-05`);
    expect(okPuzzleRes.status).toBe(200);
  });

  it('computes live hints via POST /api/hint and rejects invalid payloads', async () => {
    const { baseUrl } = await startTestServer();
    const res = await fetch(`${baseUrl}/api/hint`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateKey: '2026-12-04', placements: {} }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      hint: { action: string; jewelId: string; gearKind: string };
    };
    expect(body.ok).toBe(true);
    expect(body.hint.action).toBe('place');
    expect(body.hint.jewelId).toMatch(/^J\d+$/);

    const badRes = await fetch(`${baseUrl}/api/hint`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateKey: '2026-12-04',
        placements: { D: 'B24' },
      }),
    });
    expect(badRes.status).toBe(400);
  });

  it('verifies solutions authoritatively on POST /api/submit, updates leaderboard/stats/flair, and blocks fake clears', async () => {
    const { baseUrl, state } = await startTestServer();
    const todayKey = new Date().toISOString().slice(0, 10);
    const puzzle = generateDailyPuzzle(todayKey);

    // 1. Reject unsolved / fake clear
    const fakeRes = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateKey: todayKey,
        placements: {},
        jamsEncountered: 0,
        elapsedSec: 12,
        hintsUsed: 0,
      }),
    });
    expect(fakeRes.status).toBe(400);

    // 2. Accept verified optimal clear
    const submitRes = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateKey: todayKey,
        placements: puzzle.optimalSolution,
        jamsEncountered: 0,
        elapsedSec: 27,
        hintsUsed: 0,
      }),
    });
    expect(submitRes.status).toBe(200);
    const submitJson = (await submitRes.json()) as {
      ok: boolean;
      streak: number;
      tier: string;
      shareCard: string;
      leaderboard: Array<{ username: string; gearsUsed: number }>;
      stats: { totalClears: number; goldClears: number };
    };

    expect(submitJson.ok).toBe(true);
    expect(submitJson.streak).toBe(1);
    expect(submitJson.tier).toBe('Gold');
    expect(submitJson.shareCard).toContain('GOLD');
    expect(submitJson.leaderboard[0].username).toBe('horologist_ch');
    expect(submitJson.leaderboard[0].gearsUsed).toBe(puzzle.par);
    expect(submitJson.stats.totalClears).toBe(1);
    expect(submitJson.stats.goldClears).toBe(1);
    expect(state.flairs).toHaveLength(1);
    expect(state.flairs[0].text).toBe('1d GearTrain Streak');

    // 3. Leaderboard endpoint reflects recorded clear
    const lbRes = await fetch(`${baseUrl}/api/leaderboard/${todayKey}`);
    expect(lbRes.status).toBe(200);
    const lbJson = (await lbRes.json()) as {
      leaderboard: Array<{ username: string }>;
      stats: { totalClears: number };
    };
    expect(lbJson.leaderboard).toHaveLength(1);
    expect(lbJson.stats.totalClears).toBe(1);
  });

  it('handles /api/share-comment, /internal/on-app-install, and /internal/menu/post-create', async () => {
    const { baseUrl, state } = await startTestServer();

    const commentRes = await fetch(`${baseUrl}/api/share-comment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shareCard: 'GearTrain Daily 2026-12-04 | 5/5 GOLD | 0 jams | 28s',
      }),
    });
    expect(commentRes.status).toBe(200);
    expect(state.comments).toHaveLength(1);
    expect(state.comments[0].id).toBe('t3_abc123');

    const installRes = await fetch(`${baseUrl}/internal/on-app-install`, {
      method: 'POST',
    });
    expect(installRes.status).toBe(200);
    expect(state.posts).toHaveLength(1);
    expect(state.posts[0].title).toContain('GearTrain #');

    const menuRes = await fetch(`${baseUrl}/internal/menu/post-create`, {
      method: 'POST',
    });
    expect(menuRes.status).toBe(200);
    const menuJson = (await menuRes.json()) as { navigateTo: string };
    expect(menuJson.navigateTo).toContain('reddit.com/r/GearTrainDaily');
  });

  it('increments streak continuously when previous UTC day was solved and resets after a 2-day gap', async () => {
    const { baseUrl, redis } = await startTestServer({ username: 'streak_tester' });
    const todayKey = new Date().toISOString().slice(0, 10);
    const prevDate = new Date(Date.parse(`${todayKey}T00:00:00Z`) - 86400000)
      .toISOString()
      .slice(0, 10);

    await redis.set('geartrain:streak:streak_tester', '4');
    await redis.set('geartrain:last_solved:streak_tester', prevDate);

    const puzzle = generateDailyPuzzle(todayKey);
    const submitRes = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateKey: todayKey,
        placements: puzzle.optimalSolution,
        jamsEncountered: 0,
        elapsedSec: 19,
        hintsUsed: 0,
      }),
    });
    const json = (await submitRes.json()) as { streak: number };
    expect(json.streak).toBe(5);

    // Simulate broken streak (solved 3 days ago) on /api/init
    const oldDate = new Date(Date.parse(`${todayKey}T00:00:00Z`) - 3 * 86400000)
      .toISOString()
      .slice(0, 10);
    await redis.set('geartrain:last_solved:streak_tester', oldDate);
    const initRes = await fetch(`${baseUrl}/api/init?date=${todayKey}`);
    const initJson = (await initRes.json()) as { streak: number };
    expect(initJson.streak).toBe(0);
  });

  it('prevents double-counting daily stats on repeat submission while upgrading personal best', async () => {
    const { baseUrl } = await startTestServer({ username: 'repeat_player' });
    const todayKey = new Date().toISOString().slice(0, 10);
    const puzzle = generateDailyPuzzle(todayKey);

    const first = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateKey: todayKey,
        placements: puzzle.optimalSolution,
        jamsEncountered: 2,
        elapsedSec: 65,
        hintsUsed: 1,
      }),
    });
    expect(first.status).toBe(200);

    const second = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateKey: todayKey,
        placements: puzzle.optimalSolution,
        jamsEncountered: 0,
        elapsedSec: 24,
        hintsUsed: 0,
      }),
    });
    expect(second.status).toBe(200);
    const json = (await second.json()) as {
      stats: { totalClears: number };
      leaderboard: Array<{ elapsedSec: number; hintsUsed: number; jamsEncountered: number }>;
    };
    expect(json.stats.totalClears).toBe(1);
    expect(json.leaderboard).toHaveLength(1);
    expect(json.leaderboard[0].elapsedSec).toBe(24);
    expect(json.leaderboard[0].hintsUsed).toBe(0);
    expect(json.leaderboard[0].jamsEncountered).toBe(0);
  });

  it('rejects over-budget tray submissions on POST /api/submit', async () => {
    const { baseUrl } = await startTestServer();
    const puzzle = generateDailyPuzzle('2026-12-04');
    // Put B12 on every open jewel to exceed tray stock
    const overPlacements: Record<string, string> = {};
    for (const b of puzzle.bearings) {
      if (b.role === 'open') overPlacements[b.id] = 'B12';
    }
    const res = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateKey: '2026-12-04',
        placements: overPlacements,
      }),
    });
    expect(res.status).toBe(400);
  });

  it('computes practice-mode hints via POST /api/hint and rejects already-solved boards with 422', async () => {
    const { baseUrl } = await startTestServer();
    const res = await fetch(`${baseUrl}/api/hint`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ practiceIndex: 3, placements: {} }),
    });
    expect(res.status).toBe(200);

    const solvedPuzzle = generateDailyPuzzle('2026-12-04');
    const solvedRes = await fetch(`${baseUrl}/api/hint`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateKey: '2026-12-04',
        placements: solvedPuzzle.optimalSolution,
      }),
    });
    expect(solvedRes.status).toBe(422);
  });

  it('rejects invalid dates on /api/leaderboard/:date and invalid postId/missing card on /api/share-comment', async () => {
    const { baseUrl } = await startTestServer({ postId: 'bad_prefix' });
    const lbRes = await fetch(`${baseUrl}/api/leaderboard/2026-13-45`);
    expect(lbRes.status).toBe(400);

    const missingCard = await fetch(`${baseUrl}/api/share-comment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(missingCard.status).toBe(400);

    const badPostId = await fetch(`${baseUrl}/api/share-comment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shareCard: 'GearTrain Daily 2026-12-04 | 5/5 GOLD' }),
    });
    expect(badPostId.status).toBe(400);
  });

  it('orders multi-player daily leaderboard by gearsUsed, then hintsUsed, jamsEncountered, and elapsedSec', async () => {
    const { baseUrl, redis } = await startTestServer({ username: 'player_fast' });
    const todayKey = new Date().toISOString().slice(0, 10);
    const puzzle = generateDailyPuzzle(todayKey);

    // Seed an existing slower entry in Redis
    await redis.set(
      `geartrain:leaderboard:${todayKey}`,
      JSON.stringify([
        {
          username: 'player_slow',
          gearsUsed: puzzle.par,
          jamsEncountered: 0,
          elapsedSec: 55,
          hintsUsed: 0,
          streak: 2,
          tier: 'Gold',
        },
      ])
    );

    const res = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateKey: todayKey,
        placements: puzzle.optimalSolution,
        jamsEncountered: 0,
        elapsedSec: 21,
        hintsUsed: 0,
      }),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      leaderboard: Array<{ username: string; elapsedSec: number }>;
    };
    expect(json.leaderboard[0].username).toBe('player_fast');
    expect(json.leaderboard[1].username).toBe('player_slow');
  });

  it('rejects unknown jewel IDs and non-object placements on POST /api/submit', async () => {
    const { baseUrl } = await startTestServer();
    const res1 = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateKey: '2026-12-04',
        placements: { J99: 'B24' },
      }),
    });
    expect(res1.status).toBe(400);

    const res2 = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateKey: '2026-12-04',
        placements: null,
      }),
    });
    expect(res2.status).toBe(400);
  });
});
