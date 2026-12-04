import type { GearKind } from '../../shared/types.js';
import { buildGearPath } from '../gearSvg.js';

interface GearIconProps {
  readonly kind: GearKind;
  readonly size?: number;
}

export function GearIcon({ kind, size = 36 }: GearIconProps) {
  const lowerPath =
    kind === 'B12'
      ? buildGearPath(12, 11, 2.2, 2.5)
      : kind === 'B24' || kind === 'C24_12'
        ? buildGearPath(20, 15, 2.0, 2.4)
        : null;

  const upperPath =
    kind === 'S24'
      ? buildGearPath(20, 15, 2.0, 2.4)
      : kind === 'C24_12'
        ? buildGearPath(12, 8.5, 1.8, 2.0)
        : null;

  return (
    <svg
      width={size}
      height={size}
      viewBox="-20 -20 40 40"
      aria-hidden="true"
      className="gear-tray-svg"
    >
      {lowerPath && (
        <g>
          <path
            d={lowerPath}
            fill="#C89638"
            stroke="#7A5212"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <circle
            cx="0"
            cy="0"
            r={kind === 'B12' ? 5.2 : 9.2}
            fill="none"
            stroke="#7A5212"
            strokeWidth="0.9"
            strokeOpacity="0.55"
          />
        </g>
      )}
      {upperPath && (
        <g>
          <path
            d={upperPath}
            fill="#254EB8"
            stroke="#142C70"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <circle
            cx="0"
            cy="0"
            r={kind === 'C24_12' ? 4.4 : 9.2}
            fill="none"
            stroke="#93B4F5"
            strokeWidth="0.9"
            strokeOpacity="0.6"
          />
        </g>
      )}
      {/* Signature Ruby Jewel Bushing */}
      <circle
        cx="0"
        cy="0"
        r="3.2"
        fill="#BE123C"
        stroke="#F7F4EC"
        strokeWidth="1"
      />
      <circle cx="0" cy="0" r="1.2" fill="#F7F4EC" />
    </svg>
  );
}
