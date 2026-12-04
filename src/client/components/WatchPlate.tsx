import { useEffect, useMemo, useRef, useState } from 'react';
import {
  checkPlacementClearance,
  getEffectiveLayers,
} from '../../shared/engine.js';
import {
  formatRpmCompact,
  isZeroRational,
  toFloat,
} from '../../shared/rational.js';
import {
  GEAR_SPECS,
  PLATE_HEIGHT,
  PLATE_WIDTH,
  type DailyPuzzle,
  type GearKind,
  type JewelBearing,
  type LiveHint,
  type MovementEvaluation,
  type Placements,
} from '../../shared/types.js';
import {
  buildGearPath,
  buildSpokeCutouts,
  computeMeshPhaseAngles,
} from '../gearSvg.js';

const UNIT_PX = 50;
const ORIGIN_X = 75;
const ORIGIN_Y = 75;
const VIEW_W = 750;
const VIEW_H = 550;
// Smooth horological display speed: 60 RPM -> 96 deg/s (exact ratio preserved across all wheels)
const DEG_PER_SEC_AT_60_RPM = 96;

function gx(x: number): number {
  return ORIGIN_X + x * UNIT_PX;
}

function gy(y: number): number {
  return ORIGIN_Y + y * UNIT_PX;
}

interface WatchPlateProps {
  readonly puzzle: DailyPuzzle;
  readonly placements: Placements;
  readonly evaluation: MovementEvaluation;
  readonly selectedGear: GearKind;
  readonly activeHint: LiveHint | null;
  readonly onJewelClick: (jewelId: string) => void;
  readonly onJewelHover?: (statusText: string | null) => void;
}

interface GearBodyProps {
  readonly teeth: 12 | 24 | 36;
  readonly radiusUnits: 1 | 2 | 3;
  readonly plane: 'lower' | 'upper';
  readonly role: 'drive' | 'target' | 'open';
  readonly satisfied?: boolean;
  readonly jammed?: boolean;
}

function GearWheelBody({
  teeth,
  radiusUnits,
  plane,
  role,
  satisfied,
  jammed,
}: GearBodyProps) {
  const pitchR = radiusUnits * UNIT_PX;
  const gearPath = buildGearPath(teeth, pitchR, 4.0, 4.8);
  const spokeCount = teeth === 36 ? 6 : 5;
  const cutouts = radiusUnits >= 2 ? buildSpokeCutouts(pitchR, spokeCount) : [];

  const isLower = plane === 'lower';
  const fill = jammed
    ? isLower
      ? '#C78578'
      : '#6D68A8'
    : isLower
      ? role === 'drive'
        ? '#B88424'
        : '#CC9B3E'
      : role === 'drive'
        ? '#1A3A96'
        : '#2752BD';

  const stroke = jammed
    ? '#8F1D1D'
    : isLower
      ? '#734C0F'
      : '#132866';

  const rimHighlight = isLower ? '#E5C072' : '#7BA0EC';

  return (
    <g>
      <path
        d={gearPath}
        fill={fill}
        stroke={stroke}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Machined wheel cutout windows */}
      {cutouts.map((c, idx) => (
        <path
          key={idx}
          d={c}
          fill={isLower ? '#EFE9D8' : 'rgba(239, 233, 216, 0.72)'}
          stroke={stroke}
          strokeWidth="1.1"
        />
      ))}
      {/* Inner rim chamfer ring */}
      <circle
        cx="0"
        cy="0"
        r={Math.max(10, pitchR - 8)}
        fill="none"
        stroke={rimHighlight}
        strokeWidth="1.2"
        strokeOpacity="0.65"
      />
      {/* Pitch circle drafting hairline */}
      <circle
        cx="0"
        cy="0"
        r={pitchR}
        fill="none"
        stroke={satisfied ? '#15803D' : stroke}
        strokeWidth={satisfied ? '1.6' : '0.8'}
        strokeDasharray={satisfied ? 'none' : '3 3'}
        strokeOpacity={satisfied ? '0.9' : '0.35'}
      />
      {/* Rotation index tick on tooth #0 so speed & direction are unmistakable */}
      <line
        x1="0"
        y1="0"
        x2={pitchR - 9}
        y2="0"
        stroke={isLower ? '#5C3B09' : '#DCE7FF'}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />
      <circle
        cx={pitchR - 11}
        cy="0"
        r="2.4"
        fill={isLower ? '#5C3B09' : '#DCE7FF'}
        fillOpacity="0.85"
      />
    </g>
  );
}

export function WatchPlate({
  puzzle,
  placements,
  evaluation,
  selectedGear,
  activeHint,
  onJewelClick,
  onJewelHover,
}: WatchPlateProps) {
  const [hoveredJewelId, setHoveredJewelId] = useState<string | null>(null);
  const lowerRotorRefs = useRef<Map<string, SVGGElement>>(new Map());
  const upperRotorRefs = useRef<Map<string, SVGGElement>>(new Map());
  const animTimeRef = useRef<number>(0);

  const phases = useMemo(
    () => computeMeshPhaseAngles(puzzle, placements, evaluation),
    [puzzle, placements, evaluation]
  );

  // Smooth RAF rotation driving SVG group transforms directly (zero React re-renders per frame)
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const applyAngles = (elapsedSec: number) => {
      for (const bearing of puzzle.bearings) {
        const base = phases[bearing.id] ?? 0;
        const rpm = evaluation.liveRpm[bearing.id];
        const rpmFloat = rpm && !isZeroRational(rpm) ? toFloat(rpm) : 0;
        const deg =
          (base + elapsedSec * (rpmFloat / 60) * DEG_PER_SEC_AT_60_RPM) % 360;
        const tf = `rotate(${deg.toFixed(2)})`;
        const lowEl = lowerRotorRefs.current.get(bearing.id);
        if (lowEl) lowEl.setAttribute('transform', tf);
        const upEl = upperRotorRefs.current.get(bearing.id);
        if (upEl) upEl.setAttribute('transform', tf);
      }
    };

    applyAngles(animTimeRef.current);

    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      return;
    }

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      animTimeRef.current += dt;
      applyAngles(animTimeRef.current);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [puzzle.bearings, phases, evaluation.liveRpm]);

  const bearingById = useMemo(
    () => new Map(puzzle.bearings.map((b) => [b.id, b])),
    [puzzle.bearings]
  );

  const targetStatusById = useMemo(
    () => new Map(evaluation.targets.map((t) => [t.jewelId, t])),
    [evaluation.targets]
  );

  const hoverPreview = useMemo(() => {
    if (!hoveredJewelId) return null;
    const bearing = bearingById.get(hoveredJewelId);
    if (!bearing || bearing.role !== 'open') return null;
    if (placements[hoveredJewelId]) {
      return {
        type: 'remove' as const,
        bearing,
        existingKind: placements[hoveredJewelId],
      };
    }
    const check = checkPlacementClearance(
      puzzle,
      placements,
      hoveredJewelId,
      selectedGear
    );
    return {
      type: 'place' as const,
      bearing,
      kind: selectedGear,
      check,
    };
  }, [hoveredJewelId, bearingById, placements, puzzle, selectedGear]);

  useEffect(() => {
    if (!onJewelHover) return;
    if (!hoverPreview) {
      onJewelHover(null);
      return;
    }
    if (hoverPreview.type === 'remove') {
      onJewelHover(
        `Click ${hoverPreview.bearing.id} to remove ${GEAR_SPECS[hoverPreview.existingKind].shortLabel}`
      );
      return;
    }
    if (!hoverPreview.check.ok) {
      onJewelHover(hoverPreview.check.reason);
      return;
    }
    const meshCount = hoverPreview.check.meshesWith.length;
    if (meshCount > 0) {
      const names = hoverPreview.check.meshesWith
        .map((m) => `${m.jewelId} (${m.plane === 'lower' ? 'Brass' : 'Steel'})`)
        .join(', ');
      onJewelHover(
        `Install ${GEAR_SPECS[hoverPreview.kind].shortLabel} on ${hoverPreview.bearing.id} · meshes with ${names}`
      );
    } else {
      onJewelHover(
        `Install ${GEAR_SPECS[hoverPreview.kind].shortLabel} on ${hoverPreview.bearing.id} · free clearance`
      );
    }
  }, [hoverPreview, onJewelHover]);

  const occupiedEntries = useMemo(() => {
    const out: Array<{
      bearing: JewelBearing;
      layers: NonNullable<ReturnType<typeof getEffectiveLayers>>;
      placedKind?: GearKind;
    }> = [];
    for (const b of puzzle.bearings) {
      const layers = getEffectiveLayers(b, placements[b.id]);
      if (layers) {
        out.push({ bearing: b, layers, placedKind: placements[b.id] });
      }
    }
    return out;
  }, [puzzle.bearings, placements]);

  const jammedSet = useMemo(
    () => new Set(evaluation.jammedJewelIds),
    [evaluation.jammedJewelIds]
  );

  return (
    <div className="watchplate-frame">
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className="watchplate-svg"
        role="img"
        aria-label={`GearTrain movement plate for ${puzzle.caliberName}`}
      >
        <defs>
          {/* Subtle Geneva-stripes diagonal milling pattern for the brass baseplate */}
          <pattern
            id="geneva-stripes"
            width="14"
            height="14"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="14"
              stroke="#E4DCC6"
              strokeWidth="1.2"
            />
          </pattern>
          <filter id="upper-bridge-shadow" x="-15%" y="-15%" width="130%" height="130%">
            <feDropShadow
              dx="0"
              dy="2"
              stdDeviation="2.5"
              floodColor="#171C24"
              floodOpacity="0.16"
            />
          </filter>
        </defs>

        {/* Outer milled watchplate chassis */}
        <rect
          x="10"
          y="10"
          width={VIEW_W - 20}
          height={VIEW_H - 20}
          rx="16"
          fill="#EFE9D8"
          stroke="#CFC5AA"
          strokeWidth="1.5"
        />
        <rect
          x="16"
          y="16"
          width={VIEW_W - 32}
          height={VIEW_H - 32}
          rx="12"
          fill="url(#geneva-stripes)"
          stroke="#DDD5BE"
          strokeWidth="1"
        />

        {/* Corner watchmaker mounting screws */}
        {[
          [32, 32],
          [VIEW_W - 32, 32],
          [32, VIEW_H - 32],
          [VIEW_W - 32, VIEW_H - 32],
        ].map(([sx, sy], i) => (
          <g key={i} transform={`translate(${sx}, ${sy})`}>
            <circle
              cx="0"
              cy="0"
              r="5.5"
              fill="#D9D0B8"
              stroke="#9D9278"
              strokeWidth="1"
            />
            <line
              x1="-3.8"
              y1="-1.5"
              x2="3.8"
              y2="1.5"
              stroke="#7A7059"
              strokeWidth="1.1"
            />
          </g>
        ))}

        {/* Precision 12x8 integer grid dots */}
        <g opacity="0.45">
          {Array.from({ length: PLATE_WIDTH - 1 }, (_, ix) =>
            Array.from({ length: PLATE_HEIGHT - 1 }, (_, iy) => (
              <circle
                key={`${ix}-${iy}`}
                cx={gx(ix + 1)}
                cy={gy(iy + 1)}
                r="1.3"
                fill="#A79B7E"
              />
            ))
          )}
        </g>

        {/* Active mesh link center-to-center hairlines */}
        <g>
          {evaluation.meshLinks.map((link, idx) => {
            const a = bearingById.get(link.fromId);
            const b = bearingById.get(link.toId);
            if (!a || !b) return null;
            const isLower = link.plane === 'lower';
            return (
              <line
                key={`${link.fromId}-${link.toId}-${link.plane}-${idx}`}
                x1={gx(a.x)}
                y1={gy(a.y)}
                x2={gx(b.x)}
                y2={gy(b.y)}
                stroke={
                  evaluation.jammed && link.powered
                    ? '#B91C1C'
                    : isLower
                      ? '#9A6B19'
                      : '#1E40AF'
                }
                strokeWidth="1.4"
                strokeDasharray="4 4"
                strokeOpacity={link.powered ? 0.45 : 0.2}
              />
            );
          })}
        </g>

        {/* LAYER 1: Lower Brass Plane Gears */}
        <g>
          {occupiedEntries.map(({ bearing, layers }) => {
            if (!layers.lower) return null;
            const tStatus = targetStatusById.get(bearing.id);
            return (
              <g
                key={`lower-${bearing.id}`}
                transform={`translate(${gx(bearing.x)}, ${gy(bearing.y)})`}
              >
                <g
                  ref={(el) => {
                    if (el) lowerRotorRefs.current.set(bearing.id, el);
                    else lowerRotorRefs.current.delete(bearing.id);
                  }}
                >
                  <GearWheelBody
                    teeth={layers.lower.teeth}
                    radiusUnits={layers.lower.radius}
                    plane="lower"
                    role={bearing.role}
                    satisfied={tStatus?.satisfied}
                    jammed={jammedSet.has(bearing.id)}
                  />
                </g>
              </g>
            );
          })}
        </g>

        {/* LAYER 2: Upper Blued-Steel Bridge Plane Gears */}
        <g filter="url(#upper-bridge-shadow)">
          {occupiedEntries.map(({ bearing, layers }) => {
            if (!layers.upper) return null;
            const tStatus = targetStatusById.get(bearing.id);
            return (
              <g
                key={`upper-${bearing.id}`}
                transform={`translate(${gx(bearing.x)}, ${gy(bearing.y)})`}
              >
                <g
                  ref={(el) => {
                    if (el) upperRotorRefs.current.set(bearing.id, el);
                    else upperRotorRefs.current.delete(bearing.id);
                  }}
                >
                  <GearWheelBody
                    teeth={layers.upper.teeth}
                    radiusUnits={layers.upper.radius}
                    plane="upper"
                    role={bearing.role}
                    satisfied={tStatus?.satisfied}
                    jammed={jammedSet.has(bearing.id)}
                  />
                </g>
              </g>
            );
          })}
        </g>

        {/* Hover Placement Ghost & Clearance Preview */}
        {hoverPreview && hoverPreview.type === 'place' && (
          <g pointerEvents="none">
            {(() => {
              const spec = GEAR_SPECS[hoverPreview.kind];
              const cx = gx(hoverPreview.bearing.x);
              const cy = gy(hoverPreview.bearing.y);
              const ok = hoverPreview.check.ok;
              return (
                <>
                  {spec.lower && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={spec.lower.radius * UNIT_PX}
                      fill={
                        ok
                          ? 'rgba(182, 131, 42, 0.14)'
                          : 'rgba(185, 28, 28, 0.14)'
                      }
                      stroke={ok ? '#9A6B19' : '#B91C1C'}
                      strokeWidth="2"
                      strokeDasharray="6 4"
                    />
                  )}
                  {spec.upper && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={spec.upper.radius * UNIT_PX}
                      fill={
                        ok
                          ? 'rgba(30, 64, 175, 0.14)'
                          : 'rgba(185, 28, 28, 0.14)'
                      }
                      stroke={ok ? '#1E40AF' : '#B91C1C'}
                      strokeWidth="2"
                      strokeDasharray="6 4"
                    />
                  )}
                  {ok &&
                    hoverPreview.check.meshesWith.map((m, idx) => {
                      const other = bearingById.get(m.jewelId);
                      if (!other) return null;
                      return (
                        <line
                          key={idx}
                          x1={cx}
                          y1={cy}
                          x2={gx(other.x)}
                          y2={gy(other.y)}
                          stroke={m.plane === 'lower' ? '#9A6B19' : '#1E40AF'}
                          strokeWidth="2.2"
                          strokeDasharray="4 3"
                        />
                      );
                    })}
                  {!ok &&
                    hoverPreview.check.conflicts.map((c, idx) => {
                      const other = bearingById.get(c.jewelB);
                      if (!other) return null;
                      return (
                        <line
                          key={idx}
                          x1={cx}
                          y1={cy}
                          x2={gx(other.x)}
                          y2={gy(other.y)}
                          stroke="#B91C1C"
                          strokeWidth="2.5"
                          strokeDasharray="5 3"
                        />
                      );
                    })}
                </>
              );
            })()}
          </g>
        )}

        {/* Mechanical Jam Conflict Arcs */}
        {evaluation.jamConflicts.map((jam, idx) => {
          const a = bearingById.get(jam.fromId);
          const b = bearingById.get(jam.toId);
          if (!a || !b) return null;
          const ax = gx(a.x);
          const ay = gy(a.y);
          const bx = gx(b.x);
          const by = gy(b.y);
          const mx = (ax + bx) / 2;
          const my = (ay + by) / 2;
          return (
            <g key={`jam-${idx}`} pointerEvents="none">
              <line
                x1={ax}
                y1={ay}
                x2={bx}
                y2={by}
                stroke="#B91C1C"
                strokeWidth="3.2"
                strokeDasharray="6 4"
              />
              <circle
                cx={mx}
                cy={my}
                r="11"
                fill="#FEF2F2"
                stroke="#B91C1C"
                strokeWidth="2"
              />
              <line
                x1={mx - 4}
                y1={my - 4}
                x2={mx + 4}
                y2={my + 4}
                stroke="#B91C1C"
                strokeWidth="2"
              />
              <line
                x1={mx + 4}
                y1={my - 4}
                x2={mx - 4}
                y2={my + 4}
                stroke="#B91C1C"
                strokeWidth="2"
              />
            </g>
          );
        })}

        {/* LAYER 3: Ruby Jewel Bearings, Interactive Click Sockets & Live RPM Readouts */}
        <g>
          {puzzle.bearings.map((bearing) => {
            const cx = gx(bearing.x);
            const cy = gy(bearing.y);
            const placed = placements[bearing.id];
            const isOpen = bearing.role === 'open';
            const isDrive = bearing.role === 'drive';
            const isTarget = bearing.role === 'target';
            const tStatus = targetStatusById.get(bearing.id);
            const isHinted = activeHint?.jewelId === bearing.id;
            const isHovered = hoveredJewelId === bearing.id;
            const rpm = evaluation.liveRpm[bearing.id];
            const isJammed = jammedSet.has(bearing.id);

            const pillText = isDrive
              ? `DRIVE ${formatRpmCompact(bearing.driveRpm!)}`
              : isTarget
                ? tStatus?.satisfied
                  ? `${bearing.id} ${formatRpmCompact(tStatus.requiredRpm)}`
                  : isJammed
                    ? `${bearing.id} JAM`
                    : `${bearing.id} → ${formatRpmCompact(tStatus!.requiredRpm)}`
                : placed
                  ? isJammed
                    ? `${bearing.id} JAM`
                    : rpm && !isZeroRational(rpm)
                      ? `${bearing.id} ${formatRpmCompact(rpm)}`
                      : `${bearing.id} IDLE`
                  : bearing.id;

            const pillWidth = Math.max(
              isOpen && !placed ? 30 : 68,
              pillText.length * 6.8 + 12
            );

            const pillBg = isDrive
              ? '#171C24'
              : isTarget
                ? tStatus?.satisfied
                  ? '#15803D'
                  : isJammed
                    ? '#B91C1C'
                    : '#FFFFFF'
                : placed
                  ? isJammed
                    ? '#B91C1C'
                    : '#FFFFFF'
                  : '#F7F4EC';

            const pillFg =
              isDrive || (isTarget && (tStatus?.satisfied || isJammed)) || (placed && isJammed)
                ? '#FFFFFF'
                : '#171C24';

            const pillStroke = isTarget
              ? tStatus?.satisfied
                ? '#15803D'
                : isJammed
                  ? '#B91C1C'
                  : '#171C24'
              : isHinted
                ? '#B45309'
                : '#C9BFA5';

            return (
              <g
                key={bearing.id}
                transform={`translate(${cx}, ${cy})`}
                className={isOpen ? 'jewel-interactive' : 'jewel-fixed'}
                data-testid={`jewel-${bearing.id}`}
                data-role={bearing.role}
                data-placed={placed || ''}
                role={isOpen ? 'button' : undefined}
                tabIndex={isOpen ? 0 : undefined}
                aria-label={
                  isOpen
                    ? placed
                      ? `${bearing.id} with ${GEAR_SPECS[placed].name}, click to remove`
                      : `Open ruby jewel ${bearing.id}, click to install ${GEAR_SPECS[selectedGear].name}`
                    : `${bearing.label}`
                }
                onMouseEnter={() => isOpen && setHoveredJewelId(bearing.id)}
                onMouseLeave={() =>
                  isOpen && setHoveredJewelId((cur) => (cur === bearing.id ? null : cur))
                }
                onClick={() => isOpen && onJewelClick(bearing.id)}
                onKeyDown={(e) => {
                  if (isOpen && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onJewelClick(bearing.id);
                  }
                }}
              >
                {/* Invisible generous click hit target */}
                {isOpen && (
                  <circle
                    cx="0"
                    cy="0"
                    r="24"
                    fill="transparent"
                    style={{ cursor: 'pointer' }}
                  />
                )}

                {/* Hint target drafting ring */}
                {isHinted && (
                  <circle
                    cx="0"
                    cy="0"
                    r="21"
                    fill="rgba(180, 83, 9, 0.1)"
                    stroke="#B45309"
                    strokeWidth="2.2"
                    strokeDasharray="4 3"
                  />
                )}

                {/* Brass collar socket for open jewels */}
                {isOpen && !placed && (
                  <circle
                    cx="0"
                    cy="0"
                    r={isHovered ? 15 : 13}
                    fill="#F7F4EC"
                    stroke={isHovered ? '#171C24' : '#B0A487'}
                    strokeWidth={isHovered ? '1.8' : '1.4'}
                  />
                )}

                {/* Target Escapement emerald lock halo */}
                {isTarget && tStatus?.satisfied && (
                  <circle
                    cx="0"
                    cy="0"
                    r="16"
                    fill="none"
                    stroke="#15803D"
                    strokeWidth="2.4"
                  />
                )}

                {/* Signature Ruby Jewel Bearing Hub */}
                <circle
                  cx="0"
                  cy="0"
                  r={isDrive || isTarget ? 10 : placed ? 8.5 : 7}
                  fill="#F7F4EC"
                  stroke="#7D725B"
                  strokeWidth="1.2"
                />
                <circle
                  cx="0"
                  cy="0"
                  r={isDrive || isTarget ? 7.2 : placed ? 6 : 4.8}
                  fill={
                    isTarget && tStatus?.satisfied
                      ? '#15803D'
                      : isDrive
                        ? '#171C24'
                        : '#BE123C'
                  }
                />
                <circle
                  cx="0"
                  cy="0"
                  r={isDrive || isTarget ? 2.6 : 2}
                  fill="#F7F4EC"
                />

                {/* Crisp tabular readout tag directly beneath the bearing */}
                <g transform={`translate(0, ${isOpen && !placed ? 22 : 20})`}>
                  <rect
                    x={-pillWidth / 2}
                    y="-9"
                    width={pillWidth}
                    height="18"
                    rx="4"
                    fill={pillBg}
                    stroke={pillStroke}
                    strokeWidth="1"
                  />
                  <text
                    x="0"
                    y="3.5"
                    textAnchor="middle"
                    fill={pillFg}
                    fontSize="10.5"
                    fontFamily="'IBM Plex Mono', monospace"
                    fontWeight="500"
                  >
                    {pillText}
                  </text>
                </g>
              </g>
            );
          })}
        </g>

        {/* Subtle Plate Engraving Legend at bottom-left of baseplate */}
        <g transform={`translate(56, ${VIEW_H - 22})`} opacity="0.82">
          <circle cx="0" cy="-3" r="4" fill="#CC9B3E" stroke="#734C0F" strokeWidth="1" />
          <text
            x="9"
            y="0"
            fontSize="10.5"
            fill="#4B5563"
            fontFamily="'IBM Plex Sans', sans-serif"
          >
            Brass (Lower)
          </text>
          <circle cx="96" cy="-3" r="4" fill="#2752BD" stroke="#132866" strokeWidth="1" />
          <text
            x="105"
            y="0"
            fontSize="10.5"
            fill="#4B5563"
            fontFamily="'IBM Plex Sans', sans-serif"
          >
            Blued steel (Upper)
          </text>
          <circle cx="222" cy="-3" r="4" fill="#BE123C" />
          <text
            x="231"
            y="0"
            fontSize="10.5"
            fill="#4B5563"
            fontFamily="'IBM Plex Sans', sans-serif"
          >
            Ruby jewel bearing · 12×8 plate
          </text>
        </g>
      </svg>
    </div>
  );
}
