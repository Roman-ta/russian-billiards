// Сверка оценки бота с физикой: ширина окна, в котором шар падает (по физике), против геометрической оценки
import { Sim, DT, DEG, mulberry32 } from '../src/physics';
import { Match } from '../src/game';
import { Engine, enumerate, pocketAims } from '../src/bot';

const rnd = mulberry32(99);
const rows: Array<{ kind: string; pk: string; geo: number; phys: number; d1: number; d2: number; cut: number }> = [];
for (let g = 0; g < 14; g++) {
  const sim = new Sim();
  const m = new Match({ names: ['a', 'b'], seed: 500 + g });
  m.startFrame(sim);
  // случайная расстановка: разбой и пара случайных ударов
  const cb = sim.balls[0], apex = sim.balls.filter(b => b.num > 0).reduce((a, b) => (b.p[0] < a.p[0] ? b : a));
  sim.strike(0, Math.atan2(apex.p[1] - cb.p[1], apex.p[0] - cb.p[0]) + (rnd() - 0.5) * 0.02, 0.9, 0, 0); sim.run();
  for (let k = 0; k < 2; k++) { const on = sim.balls.filter(b => b.on); const c = on[Math.floor(rnd() * on.length)]; sim.strike(c.id, rnd() * 6.28, 0.3 + 0.4 * rnd(), 0, 0); sim.run(); }
  const eng = new Engine({}, sim.snapshot(), 1e9);
  const aims = pocketAims(eng.sim);
  const cands = enumerate(eng.reset(), aims, 0.02 * DEG).filter(c => c.kind === 'object').slice(0, 12);
  for (const c of cands) {
    // физическое окно: перебор направлений вокруг геометрического, шаг 0,002°
    const potsAt = (th: number): boolean => {
      const s = eng.reset();
      const elev = s.cueElevation(c.striker, th, 0, 0.05).elevDeg;
      const P = s.P, mr = P.muRoll * 9.81;
      const vAfter = 1.4 * Math.sqrt(0.49 + 2 * mr * c.d2), vHit = vAfter / Math.max(0.12, c.cosCut * 0.97), v0 = 1.4 * Math.sqrt(vHit * vHit + 2 * mr * c.d1);
      const power = Math.min(1, Math.sqrt(Math.max(0, (v0 - 0.08) / (P.maxBallSpeed - 0.08))));
      return eng.fate({ striker: c.striker, angle: th, power, a: 0, b: 0.05, elev }, c.object) === c.pocket;
    };
    const step = 0.004 * DEG, span = 3 * DEG;
    let lo = NaN, hi = NaN;
    for (let th = c.angle - span; th <= c.angle + span; th += step) {
      if (potsAt(th)) { if (isNaN(lo)) lo = th; hi = th; } else if (!isNaN(lo)) break;
      if (Math.abs(th - c.angle) > 0.4 * DEG && isNaN(lo) && th > c.angle) break;
    }
    const phys = isNaN(lo) ? 0 : (hi - lo) / 2;
    rows.push({ kind: c.kind, pk: aims[c.pocket].kind, geo: c.tol, phys, d1: c.d1, d2: c.d2, cut: Math.acos(c.cosCut) / DEG });
  }
}
const fmt = (x: number): string => (x / DEG).toFixed(4);
let n = 0, ratio: number[] = [];
for (const r of rows) {
  if (r.phys > 0 && r.geo > 0) ratio.push(r.phys / r.geo);
  if (n++ < 25) console.log(r.pk.padEnd(6), 'резка', r.cut.toFixed(0).padStart(2) + '°', 'd1', r.d1.toFixed(2), 'd2', r.d2.toFixed(2), '| геометрия ±' + fmt(r.geo) + '°', '| физика ±' + fmt(r.phys) + '°');
}
ratio.sort((a, b) => a - b);
console.log('ударов', rows.length, 'с окном', ratio.length, '| физика/геометрия: медиана', ratio[Math.floor(ratio.length / 2)].toFixed(2), ' четверти', ratio[Math.floor(ratio.length / 4)].toFixed(2), ratio[Math.floor(ratio.length * 3 / 4)].toFixed(2));
console.log('без окна (геометрия думала, что падает):', rows.filter(r => r.phys === 0).length);
void DT;
