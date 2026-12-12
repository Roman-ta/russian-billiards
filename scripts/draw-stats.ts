// Оттяжка в нашей физике: прямой удар в лоб, на сколько биток откатывается назад после соударения.
// Запуск: npx tsx scripts/draw-stats.ts [смещение, мм] [JSON с параметрами физики]
// Пример: npx tsx scripts/draw-stats.ts 10 '{"spinFade":1e9}'
// Стол удлинён до 30 м, чтобы борта не мешали; прицельный после касания снимается со стола.

import { DT, Sim, defaultParams, type PhysicsParams } from '../src/physics';

const mm = Number(process.argv[2] || 10);
const extra: Partial<PhysicsParams> = process.argv[3] ? JSON.parse(process.argv[3]) : {};

/** Откат назад, м (минус — биток ушёл вперёд); скорость битка в момент касания и доля оставшейся оттяжки */
export function drawBack(dist: number, power: number, mmLow: number, params: Partial<PhysicsParams> = {}): { back: number; vHit: number; spinHit: number } {
  const s = new Sim({ ...defaultParams(), tableLength: 30, ...params });
  s.addBall(0, -dist, 0); s.addBall(1, 0, 0);
  s.strike(0, 0, power, 0, -mmLow / 34);
  let cx: number | null = null, vHit = 0, spinHit = 0;
  while (s.isMoving() && s.time < 60) {
    s.advance(DT);
    if (cx === null && s.events.some(e => e.type === 'ball')) {
      const c = s.balls[0];
      cx = c.p[0]; s.balls[1].on = false;
      vHit = c.v[0]; spinHit = -c.w[1] * s.R;
    }
  }
  return { back: (cx ?? 0) - s.balls[0].p[0], vHit, spinHit };
}

const dists = [0.3, 0.6, 1.0, 1.5, 2.0];
const powers = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
const sim = new Sim({ ...defaultParams(), ...extra });
console.log('точка удара ' + mm + ' мм ниже центра; параметры: ' + (process.argv[3] || 'по умолчанию'));
console.log('откат, м   ' + powers.map(p => ('сила ' + Math.round(p * 100) + '%').padStart(9)).join(''));
console.log('скорость   ' + powers.map(p => (sim.ballSpeedFor(p).toFixed(1) + ' м/с').padStart(9)).join(''));
for (const d of dists) {
  console.log(('шар в ' + d.toFixed(1) + ' м').padEnd(11) + powers.map(p => drawBack(d, p, mm, extra).back.toFixed(2).padStart(9)).join(''));
}
