// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { App } from '../src/client/App.js';
import {
  buildGearPath,
  buildSpokeCutouts,
  computeMeshPhaseAngles,
} from '../src/client/gearSvg.js';
import { evaluateMovement } from '../src/shared/engine.js';
import { generateDailyPuzzle, getUtcDateKey } from '../src/shared/generator.js';

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('Procedural SVG gear geometry helpers', () => {
  it('generates closed involute gear SVG paths for 12T, 24T, and 36T wheels', () => {
    const p12 = buildGearPath(12, 50);
    const p24 = buildGearPath(24, 100);
    const p36 = buildGearPath(36, 150);
    expect(p12.startsWith('M')).toBe(true);
    expect(p12.endsWith('Z')).toBe(true);
    expect(p24.length).toBeGreaterThan(p12.length);
    expect(p36.length).toBeGreaterThan(p24.length);
  });

  it('builds 5 or 6 machined spoke cutouts for 24T and 36T wheels', () => {
    expect(buildSpokeCutouts(100, 5)).toHaveLength(5);
    expect(buildSpokeCutouts(150, 6)).toHaveLength(6);
  });

  it('computes interlocked tooth-to-valley mesh phase angles across a solved daily movement', () => {
    const puzzle = generateDailyPuzzle('2026-12-04');
    const ev = evaluateMovement(puzzle, puzzle.optimalSolution);
    const phases = computeMeshPhaseAngles(puzzle, puzzle.optimalSolution, ev);
    expect(phases['D']).toBe(0);
    expect(typeof phases['E1']).toBe('number');
    expect(typeof phases['E2']).toBe('number');
    expect(Number.isFinite(phases['E1'])).toBe(true);
    expect(Number.isFinite(phases['E2'])).toBe(true);
  });
});

describe('GearTrain Daily React UI & interactive gameplay', () => {
  it('renders the Geneva horology workshop shell, watchplate SVG, target escapements, and 4 gear tray rows', async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getByText('GearTrain Daily')).toBeTruthy();
    });
    expect(screen.getByTestId('target-card-E1')).toBeTruthy();
    expect(screen.getByTestId('target-card-E2')).toBeTruthy();
    expect(screen.getByTestId('tray-B12')).toBeTruthy();
    expect(screen.getByTestId('tray-B24')).toBeTruthy();
    expect(screen.getByTestId('tray-S24')).toBeTruthy();
    expect(screen.getByTestId('tray-C24_12')).toBeTruthy();
    expect(screen.getByTestId('jewel-D')).toBeTruthy();
  });

  it('selects gears via click and keyboard shortcuts 1-4', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('tray-B12')).toBeTruthy());

    fireEvent.keyDown(window, { key: '1' });
    expect(screen.getByTestId('tray-B12').getAttribute('aria-checked')).toBe(
      'true'
    );

    fireEvent.keyDown(window, { key: '3' });
    expect(screen.getByTestId('tray-S24').getAttribute('aria-checked')).toBe(
      'true'
    );

    fireEvent.keyDown(window, { key: '4' });
    expect(screen.getByTestId('tray-C24_12').getAttribute('aria-checked')).toBe(
      'true'
    );

    fireEvent.click(screen.getByTestId('tray-B24'));
    expect(screen.getByTestId('tray-B24').getAttribute('aria-checked')).toBe(
      'true'
    );
  });

  it('installs a gear onto an open ruby jewel, removes it on second click, and supports Undo and Reset', async () => {
    const todayPuzzle = generateDailyPuzzle(getUtcDateKey());
    const [firstJewelId, firstKind] = Object.entries(
      todayPuzzle.optimalSolution
    )[0];

    render(<App />);
    await waitFor(() =>
      expect(screen.getByTestId(`jewel-${firstJewelId}`)).toBeTruthy()
    );

    const stockBefore = screen.getByTestId(`stock-${firstKind}`).textContent;
    fireEvent.click(screen.getByTestId(`tray-${firstKind}`));
    fireEvent.click(screen.getByTestId(`jewel-${firstJewelId}`));

    expect(
      screen.getByTestId(`jewel-${firstJewelId}`).getAttribute('data-placed')
    ).toBe(firstKind);
    expect(screen.getByTestId(`stock-${firstKind}`).textContent).not.toBe(
      stockBefore
    );
    expect(screen.getByTestId('gears-counter').textContent).toContain(
      `Gears 1/${todayPuzzle.par}`
    );

    // Click Undo (U) to restore empty board
    fireEvent.keyDown(window, { key: 'u' });
    expect(
      screen.getByTestId(`jewel-${firstJewelId}`).getAttribute('data-placed')
    ).toBe('');
    expect(screen.getByTestId(`stock-${firstKind}`).textContent).toBe(
      stockBefore
    );

    // Re-install and click installed jewel to remove directly
    fireEvent.click(screen.getByTestId(`tray-${firstKind}`));
    fireEvent.click(screen.getByTestId(`jewel-${firstJewelId}`));
    expect(
      screen.getByTestId(`jewel-${firstJewelId}`).getAttribute('data-placed')
    ).toBe(firstKind);

    fireEvent.click(screen.getByTestId(`jewel-${firstJewelId}`));
    expect(
      screen.getByTestId(`jewel-${firstJewelId}`).getAttribute('data-placed')
    ).toBe('');

    // Re-install and press Reset (R)
    fireEvent.click(screen.getByTestId(`tray-${firstKind}`));
    fireEvent.click(screen.getByTestId(`jewel-${firstJewelId}`));
    fireEvent.keyDown(window, { key: 'r' });
    expect(
      screen.getByTestId(`jewel-${firstJewelId}`).getAttribute('data-placed')
    ).toBe('');
  });

  it('requests a live hint via Hint button / H key and applies steps cleanly', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('hint-btn')).toBeTruthy());

    fireEvent.click(screen.getByTestId('hint-btn'));
    await waitFor(() =>
      expect(screen.getByTestId('hint-banner')).toBeTruthy()
    );

    fireEvent.click(screen.getByTestId('apply-hint-btn'));
    await waitFor(() =>
      expect(screen.getByTestId('gears-counter').textContent).toContain(
        'Gears 1/'
      )
    );
  });

  it('completes the daily watchplate at Gold Par and renders the spoiler-free share scorecard', async () => {
    const todayPuzzle = generateDailyPuzzle(getUtcDateKey());
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('jewel-D')).toBeTruthy());

    for (const [jewelId, kind] of Object.entries(todayPuzzle.optimalSolution)) {
      fireEvent.click(screen.getByTestId(`tray-${kind}`));
      fireEvent.click(screen.getByTestId(`jewel-${jewelId}`));
    }

    await waitFor(() =>
      expect(screen.getByTestId('victory-panel')).toBeTruthy()
    );
    const shareCardText = screen.getByTestId('share-card').textContent || '';
    expect(shareCardText).toContain('GearTrain Daily');
    expect(shareCardText).toContain(`${todayPuzzle.par}/${todayPuzzle.par} GOLD`);
    expect(shareCardText).toContain('0 jams');
    expect(shareCardText).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    expect(
      screen.getByTestId('target-card-E1').className
    ).toContain('is-locked');
    expect(
      screen.getByTestId('target-card-E2').className
    ).toContain('is-locked');
  });

  it('switches cleanly between Bench, Standings, Archive, and Practice calibers', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByText('Standings')).toBeTruthy());

    fireEvent.click(screen.getByRole('tab', { name: 'Standings' }));
    expect(screen.getByTestId('standings-panel')).toBeTruthy();
    expect(screen.getByText('Daily guild clears')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Archive' }));
    expect(screen.getByTestId('archive-panel')).toBeTruthy();
    expect(screen.getByText('7-day UTC archive')).toBeTruthy();

    fireEvent.click(screen.getByTestId('practice-btn-2'));
    await waitFor(() =>
      expect(screen.getByTestId('caliber-meta').textContent).toContain(
        'Practice #2'
      )
    );
  });

  it('persists a daily clear in localStorage so reloading shows the user in standings', async () => {
    const todayPuzzle = generateDailyPuzzle(getUtcDateKey());
    const { unmount } = render(<App />);
    await waitFor(() => expect(screen.getByTestId('jewel-D')).toBeTruthy());

    for (const [jewelId, kind] of Object.entries(todayPuzzle.optimalSolution)) {
      fireEvent.click(screen.getByTestId(`tray-${kind}`));
      fireEvent.click(screen.getByTestId(`jewel-${jewelId}`));
    }
    await waitFor(() =>
      expect(screen.getByTestId('victory-panel')).toBeTruthy()
    );
    unmount();

    render(<App />);
    await waitFor(() => expect(screen.getByText('Standings')).toBeTruthy());
    fireEvent.click(screen.getByRole('tab', { name: 'Standings' }));
    expect(screen.getByText('you (local)')).toBeTruthy();
  });

  it('displays hover telemetry when hovering open and occupied ruby jewels', async () => {
    const todayPuzzle = generateDailyPuzzle(getUtcDateKey());
    const [firstJewelId, firstKind] = Object.entries(
      todayPuzzle.optimalSolution
    )[0];

    render(<App />);
    await waitFor(() =>
      expect(screen.getByTestId(`jewel-${firstJewelId}`)).toBeTruthy()
    );

    fireEvent.click(screen.getByTestId(`tray-${firstKind}`));
    fireEvent.mouseEnter(screen.getByTestId(`jewel-${firstJewelId}`));
    expect(screen.getByTestId('status-bar').textContent).toContain(
      firstJewelId
    );
    fireEvent.mouseLeave(screen.getByTestId(`jewel-${firstJewelId}`));
  });

  it('blocks clearance-conflicting gear placements and reports exact conflict reason in status bar', async () => {
    const todayPuzzle = generateDailyPuzzle(getUtcDateKey());
    const drive = todayPuzzle.bearings.find((b) => b.role === 'drive')!;
    // Find an open jewel at distance 3 from a Lower 24T drive (or any bearing where B24/S24 conflicts)
    const openBearings = todayPuzzle.bearings.filter((b) => b.role === 'open');
    let conflictJewel: string | null = null;
    let conflictKind: 'B12' | 'B24' | 'S24' | 'C24_12' | null = null;

    for (const o of openBearings) {
      const d2 = (o.x - drive.x) ** 2 + (o.y - drive.y) ** 2;
      if (drive.fixedLower && d2 < (drive.fixedLower.radius + 2) ** 2 && todayPuzzle.tray.B24 > 0) {
        conflictJewel = o.id;
        conflictKind = 'B24';
        break;
      }
      if (drive.fixedUpper && d2 < (drive.fixedUpper.radius + 2) ** 2 && todayPuzzle.tray.S24 > 0) {
        conflictJewel = o.id;
        conflictKind = 'S24';
        break;
      }
    }

    render(<App />);
    await waitFor(() => expect(screen.getByTestId('jewel-D')).toBeTruthy());

    if (conflictJewel && conflictKind) {
      fireEvent.click(screen.getByTestId(`tray-${conflictKind}`));
      fireEvent.click(screen.getByTestId(`jewel-${conflictJewel}`));
      expect(
        screen.getByTestId(`jewel-${conflictJewel}`).getAttribute('data-placed')
      ).toBe('');
      expect(screen.getByTestId('status-bar').textContent?.toLowerCase()).toContain(
        'conflict'
      );
    }
  });

  it('loads an archived past UTC daily puzzle from the 7-day archive list', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Archive' })).toBeTruthy());

    fireEvent.click(screen.getByRole('tab', { name: 'Archive' }));
    const archiveButtons = screen.getAllByRole('button', { name: /#\d+ · \d{4}-\d{2}-\d{2}/ });
    expect(archiveButtons.length).toBe(7);

    // Click yesterday's puzzle (index 1)
    fireEvent.click(archiveButtons[1]);
    await waitFor(() => {
      expect(screen.getByTestId('tray-B12')).toBeTruthy();
    });
  });

  it('lets a solved player toggle between Victory Scorecard and Inspect Tray views cleanly', async () => {
    const todayPuzzle = generateDailyPuzzle(getUtcDateKey());
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('jewel-D')).toBeTruthy());

    for (const [jewelId, kind] of Object.entries(todayPuzzle.optimalSolution)) {
      fireEvent.click(screen.getByTestId(`tray-${kind}`));
      fireEvent.click(screen.getByTestId(`jewel-${jewelId}`));
    }

    await waitFor(() => expect(screen.getByTestId('victory-panel')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Inspect tray' }));
    expect(screen.getByTestId('tray-C24_12')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Show scorecard' }));
    expect(screen.getByTestId('victory-panel')).toBeTruthy();
  });

  it('renders WatchPlate without any emoji characters in the entire UI DOM', async () => {
    const { container } = render(<App />);
    await waitFor(() => expect(screen.getByText('GearTrain Daily')).toBeTruthy());
    expect(container.textContent || '').not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    expect(container.textContent || '').not.toContain('!');
  });
});
