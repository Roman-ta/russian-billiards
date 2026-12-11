// Скорость физики: сколько стоит прогон удара до остановки (для бюджета бота)
import { Sim, mulberry32 } from '../src/physics';
import { Match } from '../src/game';

const sim = new Sim();
const m = new Match({ names: ['А', 'Б'], seed: 42 });
m.startFrame(sim);
const snap0 = sim.snapshot();

function timeIt(label: string, n: number, f: () => void): number {
  const t0 = performance.now();
  for (let k = 0; k < n; k++) f();
  const dt = (performance.now() - t0) / n;
  console.log(label.padEnd(44), dt.toFixed(2), 'мс');
  return dt;
}

// разбой
let simT = 0;
timeIt('разбой 85 % до остановки', 20, () => {
  sim.restore(snap0);
  const cb = sim.balls[0], apex = sim.balls.filter(b => b.num > 0).reduce((a, b) => (b.p[0] < a.p[0] ? b : a));
  sim.strike(0, Math.atan2(apex.p[1] - cb.p[1], apex.p[0] - cb.p[0]), 0.85, 0, 0);
  sim.run(); simT = sim.time;
});
console.log('  время на столе', simT.toFixed(2), 'с');
const after = sim.snapshot();
// обычные удары из позиции после разбоя: случайные биток, направление, сила
const rnd = mulberry32(7);
let total = 0, n = 0, tsum = 0;
const t0 = performance.now();
for (let k = 0; k < 200; k++) {
  sim.restore(after);
  const on = sim.balls.filter(b => b.on);
  const c = on[Math.floor(rnd() * on.length)];
  sim.strike(c.id, rnd() * 2 * Math.PI, 0.2 + 0.6 * rnd(), 0, (rnd() - 0.5) * 0.4);
  const s0 = sim.time; sim.run(); tsum += sim.time - s0; n++;
}
total = performance.now() - t0;
console.log('обычный удар до остановки (200 случайных)'.padEnd(44), (total / n).toFixed(2), 'мс; на столе в среднем', (tsum / n).toFixed(2), 'с');
// короткий прогон: 1,5 с времени на столе
const t1 = performance.now();
for (let k = 0; k < 200; k++) {
  sim.restore(after);
  const on = sim.balls.filter(b => b.on);
  const c = on[Math.floor(rnd() * on.length)];
  sim.strike(c.id, rnd() * 2 * Math.PI, 0.2 + 0.6 * rnd(), 0, 0);
  sim.run(1.5);
}
console.log('прогон на 1,5 с'.padEnd(44), ((performance.now() - t1) / 200).toFixed(2), 'мс');
