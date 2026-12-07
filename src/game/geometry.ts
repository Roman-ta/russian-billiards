// Разметка стола для правил: дом, задняя отметка, линия выставления, пирамида.

import { mulberry32, randomOrientation, type Ball, type PhysicsParams, type Quat, type Sim, type Vec2 } from '../physics';

/** Линия дома проходит через переднюю отметку: x = −L/4. Дом — между ней и передним бортом, сама линия в дом не входит */
export const kitchenLineX = (P: PhysicsParams): number => -P.tableLength / 4;
/** Задняя отметка — центр задней половины стола */
export const backSpot = (P: PhysicsParams): Vec2 => [P.tableLength / 4, 0];

/** Где по умолчанию стоит биток перед разбоем */
export const kitchenDefault = (P: PhysicsParams): Vec2 => [-P.tableLength / 4 - 0.15, 0];

/** Поставить точку в дом (центр шара строго внутри дома и на столе) */
export function clampToKitchen(sim: Sim, x: number, y: number): Vec2 {
  const L = sim.T.L, W = sim.T.W, Dc = sim.T.Dc, eps = 0.0002;
  return [Math.max(-L / 2 + Dc + eps, Math.min(-L / 4 - eps, x)), Math.max(-W / 2 + Dc + eps, Math.min(W / 2 - Dc - eps, y))];
}

/** Не налезает ли шар на другие шары; gap — зазор, чтобы шары не стояли вплотную */
export function isFree(sim: Sim, x: number, y: number, gap: number, skip: number): boolean {
  const d2 = (2 * sim.R + gap) ** 2;
  return sim.balls.every(b => b.id === skip || !b.on || (b.p[0] - x) ** 2 + (b.p[1] - y) ** 2 >= d2);
}

function putOn(b: Ball, x: number, y: number): void {
  b.on = true; b.pocket = -1; b.holeT = -1;
  b.p = [x, y]; b.v = [0, 0]; b.w = [0, 0, 0];
}

/**
 * Выставление шаров (п. 1.25): один — на заднюю отметку, несколько — по линии выставления
 * от задней отметки к заднему борту, как можно ближе, но не вплотную. Если мешают шары — как можно ближе
 * к задней отметке; если места до заднего борта не хватает — между задней отметкой и центром стола.
 */
export function respot(sim: Sim, ids: number[]): void {
  const L = sim.T.L, x0 = L / 4, xMax = L / 2 - sim.T.Dc - 0.0002, gap = 0.001, step = 0.0005;
  for (const id of ids) {
    const b = sim.balls[id];
    let x = -1;
    for (let t = x0; t <= xMax; t += step) if (isFree(sim, t, 0, gap, id)) { x = t; break; }
    if (x < 0) for (let t = x0 - step; t >= 0; t -= step) if (isFree(sim, t, 0, gap, id)) { x = t; break; }
    if (x < 0) x = 0;
    putOn(b, x, 0);
  }
}

/**
 * Места шаров в пирамиде: вершина на задней отметке, основание параллельно заднему борту, шары вплотную.
 * Неполная пирамида заполняется от вершины к основанию, нижний ряд — от середины к краям.
 */
export function rackSpots(P: PhysicsParams, count: number, seed: number): Array<{ p: Vec2; q: Quat }> {
  const rnd = mulberry32(seed);
  const R = P.ballDiameter / 2, gap = 0.00006, [ax, ay] = backSpot(P);
  const out: Array<{ p: Vec2; q: Quat }> = [];
  for (let row = 0; row < 5 && out.length < count; row++) {
    const order = Array.from({ length: row + 1 }, (_, i) => i).sort((a, b) => Math.abs(a - row / 2) - Math.abs(b - row / 2) || a - b);
    for (const i of order) {
      if (out.length >= count) break;
      out.push({
        p: [ax + row * Math.sqrt(3) * (R + gap) + (rnd() - 0.5) * 0.00008, ay + (i - row / 2) * 2 * (R + gap) + (rnd() - 0.5) * 0.00008],
        q: randomOrientation(rnd)
      });
    }
  }
  // раздвинуть, если случайные зазоры дали наложение
  for (let it = 0; it < 20; it++) {
    for (let a = 0; a < out.length; a++) for (let b = a + 1; b < out.length; b++) {
      const dx = out[b].p[0] - out[a].p[0], dy = out[b].p[1] - out[a].p[1], d = Math.hypot(dx, dy), need = 2 * R + 0.00001;
      if (d < need) {
        const push = (need - d) / 2 + 1e-7;
        out[a].p[0] -= dx / d * push; out[a].p[1] -= dy / d * push; out[b].p[0] += dx / d * push; out[b].p[1] += dy / d * push;
      }
    }
  }
  return out;
}

/** Перемешать порядок шаров в пирамиде (детерминированно по seed) */
export function shuffled<T>(items: T[], seed: number): T[] {
  const rnd = mulberry32(seed), a = items.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Расставить заданные шары пирамидой */
export function rackBalls(sim: Sim, ids: number[], seed: number): void {
  const spots = rackSpots(sim.P, ids.length, seed);
  shuffled(ids, seed + 1).forEach((id, k) => { const b = sim.balls[id]; putOn(b, spots[k].p[0], spots[k].p[1]); b.q = spots[k].q; });
}

export function placeBall(b: Ball, p: Vec2): void { putOn(b, p[0], p[1]); }
