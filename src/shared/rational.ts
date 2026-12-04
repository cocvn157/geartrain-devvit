export interface Rational {
  readonly num: number;
  readonly den: number;
}

export const ZERO_RPM: Rational = { num: 0, den: 1 };

export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0 ? 1 : x;
}

export function makeRational(num: number, den = 1): Rational {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) {
    throw new Error(`Invalid rational: ${num}/${den}`);
  }
  const n0 = Math.trunc(num);
  const d0 = Math.trunc(den);
  if (n0 === 0) return ZERO_RPM;
  const sign = d0 < 0 ? -1 : 1;
  const n = n0 * sign;
  const d = Math.abs(d0);
  const g = gcd(n, d);
  return { num: n / g, den: d / g };
}

export function negateRational(r: Rational): Rational {
  if (r.num === 0) return ZERO_RPM;
  return { num: -r.num, den: r.den };
}

export function transferVelocity(
  srcRpm: Rational,
  srcTeeth: number,
  dstTeeth: number
): Rational {
  if (srcRpm.num === 0) return ZERO_RPM;
  return makeRational(-srcRpm.num * srcTeeth, srcRpm.den * dstTeeth);
}

export function eqRational(a: Rational, b: Rational): boolean {
  return a.num * b.den === b.num * a.den;
}

export function isZeroRational(r: Rational): boolean {
  return r.num === 0;
}

export function toFloat(r: Rational): number {
  return r.num / r.den;
}

export type SpinDirection = 'CW' | 'CCW' | 'IDLE';

export function rpmDirection(r: Rational): SpinDirection {
  if (r.num > 0) return 'CW';
  if (r.num < 0) return 'CCW';
  return 'IDLE';
}

export function formatRpmMagnitude(r: Rational): string {
  const absNum = Math.abs(r.num);
  if (r.den === 1) return `${absNum}`;
  return `${absNum}/${r.den}`;
}

export function formatRpmCompact(r: Rational): string {
  if (r.num === 0) return '0 RPM';
  const dir = r.num > 0 ? 'CW' : 'CCW';
  return `${formatRpmMagnitude(r)} ${dir}`;
}

export function formatRpmSigned(r: Rational): string {
  if (r.num === 0) return '0 RPM';
  const sign = r.num > 0 ? '+' : '-';
  const dir = r.num > 0 ? 'CW' : 'CCW';
  return `${sign}${formatRpmMagnitude(r)} RPM ${dir}`;
}
