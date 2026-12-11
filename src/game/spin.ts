// Точка удара по битку: где её можно выбрать. Одно правило для человека (экран) и для бота.

import type { ReachZone } from '../physics';

/** Предел точки удара в партии — вторая линия круга, 10 мм от центра шара (решение чемпиона); доли радиуса */
export const GAME_SPIN_MAX = 10 / 34;

/** Нижняя граница b (по высоте) для бокового смещения a по зоне, куда кий достаёт */
export function zoneBmin(z: ReachZone, a: number): number {
  const t = (a - z.a0) / z.da, n = z.bmin.length - 1;
  const k = Math.max(0, Math.min(n, Math.floor(t))), k2 = Math.min(n, k + 1), f = Math.max(0, Math.min(1, t - k));
  const b1 = z.bmin[k], b2 = z.bmin[k2];
  if (!isFinite(b1) || !isFinite(b2)) return Math.max(b1, b2);
  return b1 + (b2 - b1) * f;
}

/** Ближайшая допустимая точка удара: не дальше max от центра и там, куда достаёт кий */
export function clampSpin(z: ReachZone | null, a: number, b: number, max: number): [number, number] {
  const m = Math.hypot(a, b);
  if (m > max) { a *= max / m; b *= max / m; }
  if (!z || !z.limited) return [a, b];
  const lim = zoneBmin(z, a);
  if (isFinite(lim) && b >= lim) return [a, b];
  // сначала просто поднимаем точку до границы на той же вертикали — винт не меняется
  if (isFinite(lim) && lim <= Math.sqrt(Math.max(0, max * max - a * a))) return [a, lim];
  let best: [number, number] | null = null, bd = Infinity;
  const consider = (ak: number, bk: number): void => {
    const bm = Math.sqrt(Math.max(0, max * max - ak * ak));
    if (!isFinite(bk) || bk > bm + 1e-9) return;
    const bb = Math.min(bm, Math.max(bk, b)), d = Math.hypot(ak - a, bb - b);
    if (d < bd) { bd = d; best = [ak, bb]; }
  };
  consider(a, lim);
  for (let k = 0; k < z.bmin.length; k++) { const ak = z.a0 + k * z.da; if (Math.abs(ak) <= max) consider(ak, z.bmin[k]); }
  return best || [0, max];
}
