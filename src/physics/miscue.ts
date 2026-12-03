// Киксы: когда наклейка соскальзывает с шара

import { clamp, type Rng } from './math';
import type { Miscue } from './types';

/** До этого смещения (доли R, 16 мм) на обычном ударе кикса нет */
export const MISCUE_SAFE = 0.47;
/** Край круга точки удара (17 мм) */
export const MISCUE_EDGE = 0.5;

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Риск кикса: off — смещение наклейки от центра (доли R), power 0..1, elevDeg — подъём кия.
 * Обычный удар: до 16 мм кикса нет, у самого края (16–17 мм) — небольшой риск на силе.
 * Поднятый кий: бить неудобно, риск растёт с подъёмом и смещением точки удара.
 */
export function miscueRisk(off: number, power: number, elevDeg: number): number {
  const pEdge = smoothstep(MISCUE_SAFE, MISCUE_EDGE + 0.005, off) * (0.02 + 0.12 * power * power);
  const pElev = 0.9 * smoothstep(10, 50, elevDeg) * (0.35 + 0.65 * Math.min(1, off / MISCUE_EDGE)) * (0.5 + 0.5 * power);
  return clamp(1 - (1 - pEdge) * (1 - pElev), 0, 0.9);
}

/**
 * Исход кикса: шар уходит слабо и почти без вращения.
 * Вбок уводит только боковое смещение (в сторону, противоположную винту); при оттяжке и накате биток идёт прямо.
 */
export function miscueOutcome(a: number, b: number, rnd: Rng): Miscue {
  const off = Math.hypot(a, b) || 1;
  return { speed: 0.35 + 0.3 * rnd(), spin: 0.15, dev: (a / off) * (2 + 5 * rnd()) + (rnd() - 0.5) * 0.6 };
}
