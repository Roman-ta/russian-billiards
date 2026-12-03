// Расстановка пирамиды

import { mulberry32, randomOrientation, type Quat } from './math';
import type { PhysicsParams } from './params';

export interface RackBall { num: number; x: number; y: number; q: Quat }

/** Пирамида: вершина на задней отметке, основание к заднему борту, крошечные случайные зазоры */
export function rackPositions(P: PhysicsParams, seed?: number): RackBall[] {
  const rnd = mulberry32(seed || 1);
  const R = P.ballDiameter / 2, L = P.tableLength;
  const nums: number[] = [];
  for (let i = 1; i <= 15; i++) nums.push(i);
  for (let i = nums.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [nums[i], nums[j]] = [nums[j], nums[i]]; }
  const out: RackBall[] = [];
  const gap = 0.00006;
  let k = 0;
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i <= row; i++) {
      out.push({ num: nums[k++],
        x: L / 4 + row * Math.sqrt(3) * (R + gap) + (rnd() - 0.5) * 0.00008,
        y: (i - row / 2) * 2 * (R + gap) + (rnd() - 0.5) * 0.00008,
        q: randomOrientation(rnd) });
    }
  }
  // раздвинуть шары, если случайные зазоры дали наложение
  for (let it = 0; it < 20; it++) {
    for (let a = 0; a < out.length; a++) for (let b = a + 1; b < out.length; b++) {
      const dx = out[b].x - out[a].x, dy = out[b].y - out[a].y, d = Math.hypot(dx, dy);
      const need = 2 * R + 0.00001;
      if (d < need) {
        const push = (need - d) / 2 + 1e-7;
        out[a].x -= dx / d * push; out[a].y -= dy / d * push; out[b].x += dx / d * push; out[b].y += dy / d * push;
      }
    }
  }
  return out;
}
