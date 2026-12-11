// Сколько шаров падает на разбое в нашей физике: перебор мест в доме, точек на пирамиде и силы
import { Sim, mulberry32 } from '../src/physics';
import { Match, kitchenLineX } from '../src/game';

const rnd = mulberry32(3);
let n = 0, withPot = 0, totalPot = 0;
const byPower: Record<string, [number, number]> = {};
for (let k = 0; k < 240; k++) {
  const sim = new Sim();
  const m = new Match({ names: ['a', 'b'], seed: 100 + k });
  m.startFrame(sim);
  const R = sim.R, kx = kitchenLineX(sim.P);
  const cb = sim.balls[0];
  cb.p = [kx - 0.05 - rnd() * 0.3, (rnd() - 0.5) * 0.8];
  const apex = sim.balls.filter(b => b.num > 0).reduce((a, b) => (b.p[0] < a.p[0] ? b : a));
  const off = (rnd() - 0.5) * 2.2 * R;
  const nx = -(apex.p[1] - cb.p[1]), ny = apex.p[0] - cb.p[0], nl = Math.hypot(nx, ny);
  const ang = Math.atan2(apex.p[1] + ny / nl * off - cb.p[1], apex.p[0] + nx / nl * off - cb.p[0]);
  const power = 0.6 + 0.4 * rnd();
  sim.strike(0, ang, power, 0, (rnd() - 0.5) * 0.4);
  sim.run();
  const pots = sim.balls.filter(b => !b.on).length;
  n++; if (pots) withPot++; totalPot += pots;
  const key = power < 0.75 ? '60–75 %' : power < 0.9 ? '75–90 %' : '90–100 %';
  byPower[key] = byPower[key] || [0, 0]; byPower[key][0]++; if (pots) byPower[key][1]++;
}
console.log('разбоев', n, '| хоть один шар упал:', withPot, '(' + (100 * withPot / n).toFixed(0) + ' %), шаров всего', totalPot);
for (const [k, v] of Object.entries(byPower)) console.log('  сила', k, ':', v[1], 'из', v[0]);
