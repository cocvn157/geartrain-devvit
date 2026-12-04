import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  Lightbulb,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Trophy,
  Undo2,
  Wrench,
} from 'lucide-react';
import {
  buildShareCard,
  checkPlacementClearance,
  computeMedalTier,
  countRemainingTray,
  evaluateMovement,
} from '../shared/engine.js';
import {
  generatePracticePuzzle,
  getPrevUtcDateKey,
  getPuzzleNumber,
  getUtcDateKey,
} from '../shared/generator.js';
import { formatRpmCompact } from '../shared/rational.js';
import {
  GEAR_KINDS,
  GEAR_SPECS,
  type ClearRecord,
  type DailyPuzzle,
  type DailyStatsSummary,
  type GearKind,
  type LeaderboardEntry,
  type LiveHint,
  type Placements,
} from '../shared/types.js';
import {
  fetchDailySession,
  getLocalArchiveClears,
  postShareComment,
  requestLiveHint,
  submitDailyClear,
} from './api.js';
import { GearIcon } from './components/GearIcon.js';
import { WatchPlate } from './components/WatchPlate.tsx';

type RightTab = 'bench' | 'standings' | 'archive';

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function App() {
  const [mode, setMode] = useState<'devvit' | 'standalone'>('standalone');
  const [todayKey, setTodayKey] = useState<string>(() => getUtcDateKey());
  const [puzzle, setPuzzle] = useState<DailyPuzzle | null>(null);
  const [placements, setPlacements] = useState<Placements>({});
  const [history, setHistory] = useState<Placements[]>([]);
  const [selectedGear, setSelectedGear] = useState<GearKind>('C24_12');
  const [activeHint, setActiveHint] = useState<LiveHint | null>(null);
  const [hoverStatus, setHoverStatus] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: 'neutral' | 'error' | 'success';
    text: string;
  } | null>(null);

  const [jamsEncountered, setJamsEncountered] = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [streak, setStreak] = useState(0);
  const [leaderboard, setLeaderboard] = useState<readonly LeaderboardEntry[]>(
    []
  );
  const [stats, setStats] = useState<DailyStatsSummary | null>(null);
  const [archiveClears, setArchiveClears] = useState<
    Record<string, ClearRecord>
  >({});
  const [practiceIndex, setPracticeIndex] = useState(1);

  const [rightTab, setRightTab] = useState<RightTab>('bench');
  const [showVictoryCard, setShowVictoryCard] = useState(false);
  const [shareCard, setShareCard] = useState<string | null>(null);
  const [copiedCard, setCopiedCard] = useState(false);
  const [commentStatus, setCommentStatus] = useState<string | null>(null);

  const submittedPuzzleIdRef = useRef<string | null>(null);
  const prevJammedRef = useRef<boolean>(false);

  const loadDaily = useCallback(async (dateKey?: string) => {
    const session = await fetchDailySession(dateKey);
    setMode(session.mode);
    setTodayKey(session.todayKey);
    setPuzzle(session.puzzle);
    setPlacements({});
    setHistory([]);
    setActiveHint(null);
    setHoverStatus(null);
    setFeedbackBanner(null);
    setJamsEncountered(0);
    setHintsUsed(0);
    setElapsedSec(0);
    setStreak(session.streak);
    setLeaderboard(session.leaderboard);
    setStats(session.stats);
    setArchiveClears(getLocalArchiveClears());
    setShowVictoryCard(false);
    setShareCard(null);
    setCopiedCard(false);
    setCommentStatus(null);
    submittedPuzzleIdRef.current = null;
    prevJammedRef.current = false;

    const firstAvailable =
      GEAR_KINDS.find((k) => session.puzzle.tray[k] > 0) ?? 'B24';
    setSelectedGear(firstAvailable);
  }, []);

  const loadPractice = useCallback((idx: number) => {
    const p = generatePracticePuzzle(idx);
    setPracticeIndex(idx);
    setPuzzle(p);
    setPlacements({});
    setHistory([]);
    setActiveHint(null);
    setHoverStatus(null);
    setFeedbackBanner(null);
    setJamsEncountered(0);
    setHintsUsed(0);
    setElapsedSec(0);
    setShowVictoryCard(false);
    setShareCard(null);
    setCopiedCard(false);
    setCommentStatus(null);
    submittedPuzzleIdRef.current = null;
    prevJammedRef.current = false;
    setRightTab('bench');

    const firstAvailable = GEAR_KINDS.find((k) => p.tray[k] > 0) ?? 'B24';
    setSelectedGear(firstAvailable);
  }, []);

  useEffect(() => {
    void loadDaily();
  }, [loadDaily]);

  const evaluation = useMemo(
    () => (puzzle ? evaluateMovement(puzzle, placements) : null),
    [puzzle, placements]
  );

  const remainingTray = useMemo(
    () =>
      puzzle
        ? countRemainingTray(puzzle.tray, placements)
        : { B12: 0, B24: 0, S24: 0, C24_12: 0 },
    [puzzle, placements]
  );

  // Elapsed timer ticks once per second while puzzle is active and unsolved
  useEffect(() => {
    if (!puzzle || !evaluation || evaluation.solved) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [puzzle, evaluation?.solved]);

  // Track mechanical jam incidents accurately
  useEffect(() => {
    if (!evaluation) return;
    if (evaluation.jammed && !prevJammedRef.current) {
      setJamsEncountered((prev) => prev + 1);
    }
    prevJammedRef.current = evaluation.jammed;
  }, [evaluation?.jammed]);

  // Auto-submit verified movement synchronization
  useEffect(() => {
    if (!puzzle || !evaluation || !evaluation.solved) return;
    if (submittedPuzzleIdRef.current === puzzle.id) return;
    submittedPuzzleIdRef.current = puzzle.id;

    setActiveHint(null);
    setShowVictoryCard(true);
    setRightTab('bench');

    const safeElapsed = Math.max(1, elapsedSec);
    const localCard = buildShareCard({
      puzzle,
      gearsUsed: evaluation.gearsUsed,
      jamsEncountered,
      elapsedSec: safeElapsed,
      hintsUsed,
      streak: Math.max(1, streak),
    });
    setShareCard(localCard);

    void submitDailyClear({
      mode,
      puzzle,
      placements,
      gearsUsed: evaluation.gearsUsed,
      jamsEncountered,
      elapsedSec: safeElapsed,
      hintsUsed,
    }).then((res) => {
      if (res.ok) {
        setStreak(res.streak);
        setShareCard(res.shareCard);
        setLeaderboard(res.leaderboard);
        setStats(res.stats);
        setArchiveClears(getLocalArchiveClears());
      }
    });
  }, [
    puzzle,
    evaluation,
    mode,
    placements,
    jamsEncountered,
    elapsedSec,
    hintsUsed,
    streak,
  ]);

  const handleJewelClick = useCallback(
    (jewelId: string) => {
      if (!puzzle || !evaluation) return;

      // Clicking an installed gear removes it back to the tray
      if (placements[jewelId]) {
        const removedKind = placements[jewelId];
        setHistory((prev) => [...prev, placements]);
        const next: Placements = { ...placements };
        delete next[jewelId];
        setPlacements(next);
        setSelectedGear(removedKind);
        setActiveHint(null);
        setFeedbackBanner({
          tone: 'neutral',
          text: `Removed ${GEAR_SPECS[removedKind].shortLabel} from ${jewelId}`,
        });
        return;
      }

      // Check clearance & stock before installing
      const check = checkPlacementClearance(
        puzzle,
        placements,
        jewelId,
        selectedGear
      );
      if (!check.ok) {
        setFeedbackBanner({
          tone: 'error',
          text: check.reason || 'Clearance conflict',
        });
        return;
      }

      setHistory((prev) => [...prev, placements]);
      const next: Placements = { ...placements, [jewelId]: selectedGear };
      setPlacements(next);
      setActiveHint(null);

      // If current gear stock just hit 0, auto-select next available gear for smooth flow
      const nextRem = countRemainingTray(puzzle.tray, next);
      if (nextRem[selectedGear] <= 0) {
        const fallback = GEAR_KINDS.find((k) => nextRem[k] > 0);
        if (fallback) setSelectedGear(fallback);
      }

      const nextEval = evaluateMovement(puzzle, next);
      if (nextEval.jammed) {
        const conflict = nextEval.jamConflicts[0];
        setFeedbackBanner({
          tone: 'error',
          text: conflict
            ? `Mechanical jam between ${conflict.fromId} and ${conflict.toId}: ${formatRpmCompact(conflict.existingRpm)} clashes with ${formatRpmCompact(conflict.conflictingRpm)}`
            : 'Mechanical jam detected in gear train',
        });
      } else if (nextEval.solved) {
        const tier = computeMedalTier(nextEval.gearsUsed, puzzle.par);
        setFeedbackBanner({
          tone: 'success',
          text: `Escapements synchronized · ${nextEval.gearsUsed}/${puzzle.par} ${tier}`,
        });
      } else {
        setFeedbackBanner(null);
      }
    },
    [puzzle, evaluation, placements, selectedGear]
  );

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1];
      setPlacements(previous);
      setActiveHint(null);
      setFeedbackBanner(null);
      return prev.slice(0, -1);
    });
  }, []);

  const handleReset = useCallback(() => {
    if (Object.keys(placements).length === 0) return;
    setHistory((prev) => [...prev, placements]);
    setPlacements({});
    setActiveHint(null);
    setFeedbackBanner(null);
    setShowVictoryCard(false);
    submittedPuzzleIdRef.current = null;
  }, [placements]);

  const handleRequestHint = useCallback(async () => {
    if (!puzzle || !evaluation || evaluation.solved) return;
    const hint = await requestLiveHint({ mode, puzzle, placements });
    if (!hint) return;
    setActiveHint(hint);
    setHintsUsed((prev) => prev + 1);
    if (hint.action === 'place') {
      setSelectedGear(hint.gearKind);
    }
    setFeedbackBanner({
      tone: 'neutral',
      text: hint.reason,
    });
  }, [mode, puzzle, evaluation, placements]);

  const handleApplyHint = useCallback(() => {
    if (!puzzle || !activeHint) return;
    setHistory((prev) => [...prev, placements]);
    const next: Placements = { ...placements };
    if (activeHint.action === 'remove') {
      delete next[activeHint.jewelId];
    } else {
      next[activeHint.jewelId] = activeHint.gearKind;
    }
    setPlacements(next);
    setActiveHint(null);
    setFeedbackBanner(null);
  }, [puzzle, activeHint, placements]);

  const handleCopyShareCard = useCallback(async () => {
    if (!shareCard) return;
    try {
      await navigator.clipboard.writeText(shareCard);
      setCopiedCard(true);
      window.setTimeout(() => setCopiedCard(false), 2000);
    } catch {
      setCopiedCard(false);
    }
  }, [shareCard]);

  const handlePostComment = useCallback(async () => {
    if (!shareCard) return;
    setCommentStatus('Posting...');
    const res = await postShareComment(shareCard);
    setCommentStatus(
      res.ok
        ? 'Posted to Reddit thread'
        : res.error || 'Comment posting requires Devvit'
    );
  }, [shareCard]);

  // Keyboard shortcuts: 1-4 select gear, H hint, U undo, R reset
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === '1') setSelectedGear('B12');
      else if (key === '2') setSelectedGear('B24');
      else if (key === '3') setSelectedGear('S24');
      else if (key === '4') setSelectedGear('C24_12');
      else if (key === 'h') {
        e.preventDefault();
        void handleRequestHint();
      } else if (key === 'u') {
        e.preventDefault();
        handleUndo();
      } else if (key === 'r') {
        e.preventDefault();
        handleReset();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRequestHint, handleUndo, handleReset]);

  const archiveDates = useMemo(() => {
    const list: string[] = [];
    for (let i = 0; i < 7; i++) {
      list.push(getPrevUtcDateKey(todayKey, i));
    }
    return list;
  }, [todayKey]);

  if (!puzzle || !evaluation) {
    return (
      <div className="app-shell">
        <div className="loading-state">Calibrating watch movement plate...</div>
      </div>
    );
  }

  const tier = computeMedalTier(evaluation.gearsUsed, puzzle.par);
  const statusLineText = evaluation.jammed
    ? evaluation.jamConflicts[0]
      ? `Mechanical jam between ${evaluation.jamConflicts[0].fromId} and ${evaluation.jamConflicts[0].toId} — remove a conflicting gear`
      : 'Mechanical jam locked the gear train'
    : evaluation.solved
      ? `Both escapements locked at exact RPM · ${evaluation.gearsUsed}/${puzzle.par} ${tier}`
      : hoverStatus ||
        feedbackBanner?.text ||
        `Select a gear (1–4) and click any open ruby jewel · click an installed gear to remove`;

  const statusTone = evaluation.jammed
    ? 'error'
    : evaluation.solved
      ? 'success'
      : feedbackBanner?.tone === 'error'
        ? 'error'
        : 'neutral';

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand-group">
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="brand-mark"
          >
            <circle
              cx="12"
              cy="12"
              r="9.5"
              fill="#EFE9D8"
              stroke="#171C24"
              strokeWidth="1.5"
            />
            <circle
              cx="12"
              cy="12"
              r="6"
              fill="none"
              stroke="#B6832A"
              strokeWidth="2"
              strokeDasharray="2.5 1.8"
            />
            <circle cx="12" cy="12" r="2.8" fill="#BE123C" />
          </svg>
          <span className="brand-name">GearTrain Daily</span>
          <span className="caliber-meta" data-testid="caliber-meta">
            {puzzle.mode === 'daily'
              ? `#${puzzle.puzzleNumber} · ${puzzle.dateKey}`
              : `Practice #${puzzle.puzzleNumber}`}{' '}
            · {puzzle.caliberName}
          </span>
        </div>

        <nav className="header-nav" aria-label="Mode switcher">
          <button
            type="button"
            className={`nav-btn ${puzzle.mode === 'daily' && puzzle.dateKey === todayKey ? 'is-active' : ''}`}
            onClick={() => void loadDaily(todayKey)}
          >
            Today
          </button>
          <button
            type="button"
            className={`nav-btn ${rightTab === 'archive' ? 'is-active' : ''}`}
            onClick={() => setRightTab('archive')}
          >
            Archive
          </button>
          <button
            type="button"
            className={`nav-btn ${puzzle.mode === 'practice' ? 'is-active' : ''}`}
            onClick={() => loadPractice(practiceIndex)}
          >
            Practice
          </button>
        </nav>

        <div className="header-metrics">
          <span className="metric-item" title="Minimum gears needed for Gold">
            <Compass size={15} strokeWidth={1.5} />
            <span>Par {puzzle.par}</span>
          </span>
          <span className="metric-item" title="Daily streak">
            <Trophy size={15} strokeWidth={1.5} />
            <span>{streak}d</span>
          </span>
          <span className="metric-item metric-mono" data-testid="timer-display">
            <Clock size={15} strokeWidth={1.5} />
            <span>{formatTimer(elapsedSec)}</span>
          </span>
        </div>
      </header>

      <main className="workspace-grid">
        {/* LEFT STAGE: Watch Movement Plate + Live Telemetry Strip */}
        <section className="stage-column" aria-label="Watch movement plate">
          <div
            className={`telemetry-bar tone-${statusTone}`}
            data-testid="status-bar"
          >
            <div className="telemetry-left">
              {statusTone === 'error' ? (
                <AlertTriangle size={16} strokeWidth={1.5} />
              ) : statusTone === 'success' ? (
                <CheckCircle2 size={16} strokeWidth={1.5} />
              ) : (
                <Wrench size={16} strokeWidth={1.5} />
              )}
              <span className="telemetry-text">{statusLineText}</span>
            </div>
            <div className="telemetry-counts">
              <span data-testid="gears-counter">
                Gears {evaluation.gearsUsed}/{puzzle.par}
              </span>
              <span className="sep-dot" aria-hidden="true">
                ·
              </span>
              <span data-testid="jams-counter">Jams {jamsEncountered}</span>
            </div>
          </div>

          <div className="plate-container">
            <WatchPlate
              puzzle={puzzle}
              placements={placements}
              evaluation={evaluation}
              selectedGear={selectedGear}
              activeHint={activeHint}
              onJewelClick={handleJewelClick}
              onJewelHover={setHoverStatus}
            />

            {activeHint && (
              <div className="hint-toast" data-testid="hint-banner">
                <div className="hint-toast-body">
                  <Lightbulb size={16} strokeWidth={1.5} />
                  <span>{activeHint.reason}</span>
                </div>
                <div className="hint-toast-actions">
                  <button
                    type="button"
                    className="btn-primary-sm"
                    data-testid="apply-hint-btn"
                    onClick={handleApplyHint}
                  >
                    Apply step
                  </button>
                  <button
                    type="button"
                    className="btn-ghost-sm"
                    onClick={() => setActiveHint(null)}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT PANEL: Target Escapement Specs, Gear Tray, Controls, Standings & Archive */}
        <aside className="side-column">
          {/* Always-visible Target Escapement Specification Card */}
          <div className="spec-panel" aria-label="Target escapements">
            <div className="panel-head">
              <h2 className="panel-title">Target escapements</h2>
              <span className="panel-meta">
                {evaluation.targets.filter((t) => t.satisfied).length}/
                {evaluation.targets.length} locked
              </span>
            </div>
            <div className="target-grid">
              {evaluation.targets.map((target) => (
                <div
                  key={target.jewelId}
                  data-testid={`target-card-${target.jewelId}`}
                  className={`target-cell ${
                    target.satisfied
                      ? 'is-locked'
                      : target.jammed
                        ? 'is-jammed'
                        : ''
                  }`}
                >
                  <div className="target-cell-top">
                    <span className="target-id">
                      <span
                        className={`plane-dot plane-${target.plane}`}
                        aria-hidden="true"
                      />
                      {target.jewelId} · {target.teeth}T
                    </span>
                    <span className="target-badge">
                      {target.satisfied
                        ? 'Locked'
                        : target.jammed
                          ? 'Jam'
                          : target.plane === 'lower'
                            ? 'Lower'
                            : 'Upper'}
                    </span>
                  </div>
                  <div className="target-metrics">
                    <div>
                      <span className="target-label">Target</span>
                      <span className="target-value">
                        {formatRpmCompact(target.requiredRpm)}
                      </span>
                    </div>
                    <div className="target-now-col">
                      <span className="target-label">Now</span>
                      <span className="target-value">
                        {target.jammed
                          ? 'Jammed'
                          : target.currentRpm
                            ? formatRpmCompact(target.currentRpm)
                            : 'Idle'}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Tabbed Workshop Console */}
          <div className="console-panel">
            <div className="tab-strip" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'bench'}
                className={`tab-btn ${rightTab === 'bench' ? 'is-active' : ''}`}
                onClick={() => setRightTab('bench')}
              >
                <Wrench size={15} strokeWidth={1.5} />
                <span>Bench</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'standings'}
                className={`tab-btn ${rightTab === 'standings' ? 'is-active' : ''}`}
                onClick={() => setRightTab('standings')}
              >
                <Trophy size={15} strokeWidth={1.5} />
                <span>Standings</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'archive'}
                className={`tab-btn ${rightTab === 'archive' ? 'is-active' : ''}`}
                onClick={() => setRightTab('archive')}
              >
                <Archive size={15} strokeWidth={1.5} />
                <span>Archive</span>
              </button>
            </div>

            {rightTab === 'bench' && (
              <div className="tab-body">
                {showVictoryCard && shareCard ? (
                  <div className="victory-panel" data-testid="victory-panel">
                    <div className="victory-header">
                      <div className="victory-title-row">
                        <ShieldCheck size={18} strokeWidth={1.5} />
                        <h3>
                          {tier} medal · {evaluation.gearsUsed}/{puzzle.par}{' '}
                          gears
                        </h3>
                      </div>
                      <button
                        type="button"
                        className="btn-ghost-sm"
                        onClick={() => setShowVictoryCard(false)}
                      >
                        Inspect tray
                      </button>
                    </div>

                    <div className="victory-stats-row">
                      <div>
                        <span className="stat-k">Time</span>
                        <span className="stat-v">
                          {formatTimer(Math.max(1, elapsedSec))}
                        </span>
                      </div>
                      <div>
                        <span className="stat-k">Jams</span>
                        <span className="stat-v">{jamsEncountered}</span>
                      </div>
                      <div>
                        <span className="stat-k">Hints</span>
                        <span className="stat-v">{hintsUsed}</span>
                      </div>
                      <div>
                        <span className="stat-k">Streak</span>
                        <span className="stat-v">{streak}d</span>
                      </div>
                    </div>

                    <pre className="share-card-box" data-testid="share-card">
                      {shareCard}
                    </pre>

                    <div className="victory-actions">
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => void handleCopyShareCard()}
                      >
                        {copiedCard ? (
                          <Check size={15} strokeWidth={1.5} />
                        ) : (
                          <Copy size={15} strokeWidth={1.5} />
                        )}
                        <span>{copiedCard ? 'Copied' : 'Copy scorecard'}</span>
                      </button>
                      {mode === 'devvit' ? (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => void handlePostComment()}
                        >
                          <MessageSquare size={15} strokeWidth={1.5} />
                          <span>Post comment</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => loadPractice(practiceIndex + 1)}
                        >
                          <span>Next practice</span>
                        </button>
                      )}
                    </div>
                    {commentStatus && (
                      <p className="comment-feedback">{commentStatus}</p>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="tray-header-row">
                      <span className="section-label">Watchmaker tray</span>
                      {evaluation.solved && shareCard && (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => setShowVictoryCard(true)}
                        >
                          Show scorecard
                        </button>
                      )}
                    </div>

                    <div className="gear-tray" role="radiogroup" aria-label="Gear tray">
                      {GEAR_KINDS.map((kind) => {
                        const spec = GEAR_SPECS[kind];
                        const stock = remainingTray[kind];
                        const total = puzzle.tray[kind];
                        const isSelected = selectedGear === kind;
                        return (
                          <button
                            key={kind}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            data-testid={`tray-${kind}`}
                            disabled={total === 0}
                            className={`gear-row ${isSelected ? 'is-selected' : ''} ${stock === 0 ? 'is-empty' : ''}`}
                            onClick={() => setSelectedGear(kind)}
                          >
                            <GearIcon kind={kind} size={34} />
                            <div className="gear-row-info">
                              <div className="gear-row-name">{spec.name}</div>
                              <div className="gear-row-note">
                                {spec.roleNote}
                              </div>
                            </div>
                            <div className="gear-row-right">
                              <span
                                className="gear-stock"
                                data-testid={`stock-${kind}`}
                              >
                                ×{stock}
                              </span>
                              <kbd className="keycap">{spec.shortcut}</kbd>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="controls-row">
                      <button
                        type="button"
                        className="control-btn"
                        data-testid="hint-btn"
                        disabled={evaluation.solved}
                        onClick={() => void handleRequestHint()}
                      >
                        <Lightbulb size={15} strokeWidth={1.5} />
                        <span>Hint</span>
                        <kbd className="keycap">H</kbd>
                      </button>
                      <button
                        type="button"
                        className="control-btn"
                        data-testid="undo-btn"
                        disabled={history.length === 0}
                        onClick={handleUndo}
                      >
                        <Undo2 size={15} strokeWidth={1.5} />
                        <span>Undo</span>
                        <kbd className="keycap">U</kbd>
                      </button>
                      <button
                        type="button"
                        className="control-btn"
                        data-testid="reset-btn"
                        disabled={Object.keys(placements).length === 0}
                        onClick={handleReset}
                      >
                        <RotateCcw size={15} strokeWidth={1.5} />
                        <span>Reset</span>
                        <kbd className="keycap">R</kbd>
                      </button>
                    </div>

                    <p className="horology-note">
                      Same-plane gears mesh at exact r1+r2 and flip spin. Coaxial
                      24/12 crosses Brass→Steel (÷2) or Steel→Brass (×2).
                    </p>
                  </>
                )}
              </div>
            )}

            {rightTab === 'standings' && (
              <div className="tab-body" data-testid="standings-panel">
                {stats && (
                  <div className="dist-box">
                    <div className="dist-head">
                      <span>Daily guild clears</span>
                      <span className="mono-num">
                        {stats.totalClears} clears · avg {stats.avgGears} gears
                      </span>
                    </div>
                    <div className="dist-bars">
                      <div className="dist-row">
                        <span>Gold ({stats.par})</span>
                        <div className="dist-track">
                          <div
                            className="dist-fill fill-gold"
                            style={{
                              width: `${Math.round((stats.goldClears / Math.max(1, stats.totalClears)) * 100)}%`,
                            }}
                          />
                        </div>
                        <span className="mono-num">{stats.goldClears}</span>
                      </div>
                      <div className="dist-row">
                        <span>Silver ({stats.par + 1})</span>
                        <div className="dist-track">
                          <div
                            className="dist-fill fill-silver"
                            style={{
                              width: `${Math.round((stats.silverClears / Math.max(1, stats.totalClears)) * 100)}%`,
                            }}
                          />
                        </div>
                        <span className="mono-num">{stats.silverClears}</span>
                      </div>
                      <div className="dist-row">
                        <span>Bronze ({stats.par + 2}+)</span>
                        <div className="dist-track">
                          <div
                            className="dist-fill fill-bronze"
                            style={{
                              width: `${Math.round((stats.bronzeClears / Math.max(1, stats.totalClears)) * 100)}%`,
                            }}
                          />
                        </div>
                        <span className="mono-num">{stats.bronzeClears}</span>
                      </div>
                    </div>
                  </div>
                )}

                <table className="lb-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Watchmaker</th>
                      <th className="num-col">Gears</th>
                      <th className="num-col">Time</th>
                      <th className="num-col">Medal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaderboard.map((entry, idx) => (
                      <tr
                        key={`${entry.username}-${idx}`}
                        className={entry.isCurrentUser ? 'is-user-row' : ''}
                      >
                        <td className="mono-num">{idx + 1}</td>
                        <td className="user-col">{entry.username}</td>
                        <td className="num-col mono-num">{entry.gearsUsed}</td>
                        <td className="num-col mono-num">
                          {formatTimer(entry.elapsedSec)}
                        </td>
                        <td className="num-col">{entry.tier}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {stats?.isSynthetic && (
                  <p className="guild-footnote">
                    Standalone benchmark standings · live subreddit standings
                    sync automatically inside Reddit Devvit posts
                  </p>
                )}
              </div>
            )}

            {rightTab === 'archive' && (
              <div className="tab-body" data-testid="archive-panel">
                <div className="section-label">7-day UTC archive</div>
                <div className="archive-list">
                  {archiveDates.map((dKey) => {
                    const clear = archiveClears[dKey];
                    const isSelected =
                      puzzle.mode === 'daily' && puzzle.dateKey === dKey;
                    return (
                      <button
                        key={dKey}
                        type="button"
                        className={`archive-row ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => {
                          void loadDaily(dKey);
                          setRightTab('bench');
                        }}
                      >
                        <span className="mono-num">
                          #{getPuzzleNumber(dKey)} · {dKey}
                        </span>
                        <span
                          className={`archive-status ${clear ? 'is-done' : ''}`}
                        >
                          {clear
                            ? `${clear.tier} (${clear.gearsUsed})`
                            : dKey === todayKey
                              ? 'Today'
                              : 'Open'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="practice-section">
                  <div className="section-label">Practice calibers</div>
                  <div className="practice-grid">
                    {[1, 2, 3, 4, 5, 6].map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        data-testid={`practice-btn-${idx}`}
                        className={`practice-chip ${
                          puzzle.mode === 'practice' && practiceIndex === idx
                            ? 'is-selected'
                            : ''
                        }`}
                        onClick={() => loadPractice(idx)}
                      >
                        Caliber P-{idx}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
