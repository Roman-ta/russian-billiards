// Бот против бота: сила уровней, время на ход и проверка физики на сотнях ударов.
// Запуск: npx tsx scripts/selfplay.ts <уровень1> <уровень2> <партий> [seed]
// Физика проверяется после каждого удара: числа без NaN, шары не вылетают за поле и не стоят друг в друге,
// удар заканчивается, шары не разгоняются после касаний (энергия только убывает).

import { Sim, DT } from '../src/physics';
import { Match, ShotRecorder } from '../src/game';
import { planBreak, planShot, pickPenaltyBall, decideAfterFoul, decideAfterBadBreak, enumerate, pocketAims, potChance, type BotLevel, type BotState } from '../src/bot';
import { DEG } from '../src/physics';

/** Мерка трудности для статистики: шанс забить с ошибкой руки 0,1° (как видит удар сильный живой игрок) */
const REF_SIGMA = 0.1 * DEG;

const [l1, l2] = [(process.argv[2] || 'master') as BotLevel, (process.argv[3] || 'master') as BotLevel];
const frames = Number(process.argv[4] || 4), seed0 = Number(process.argv[5] || 1);
const levels: [BotLevel, BotLevel] = [l1, l2];

/** Какие удары выбирает бот: угол резки и путь шара до лузы, сколько из них забито */
interface Pick { cut: number; d1: number; d2: number; kind: string; pot: boolean; pRef: number; bestRef: number }
interface Stat { picks: Pick[]; banks: number; bankPots: number; owns: number; ownPots: number; shots: number; pots: number; points: number; fouls: number; safeties: number; misses: number; think: number[]; work: number[]; breaks: number; breakFouls: number; breakPots: number; wins: number }
const stat = (): Stat => ({ picks: [], banks: 0, bankPots: 0, owns: 0, ownPots: 0, shots: 0, pots: 0, points: 0, fouls: 0, safeties: 0, misses: 0, think: [], work: [], breaks: 0, breakFouls: 0, breakPots: 0, wins: 0 });
const S: [Stat, Stat] = [stat(), stat()];
const anomalies: string[] = [];

function energy(sim: Sim): number {
  let e = 0;
  for (const b of sim.balls) if (b.on) e += 0.5 * sim.m * (b.v[0] ** 2 + b.v[1] ** 2) + 0.5 * sim.I * (b.w[0] ** 2 + b.w[1] ** 2 + b.w[2] ** 2);
  return e;
}

function checkTable(sim: Sim, where: string): void {
  const T = sim.T, R = sim.R;
  for (const b of sim.balls) {
    if (!b.on) continue;
    if (![b.p[0], b.p[1], b.v[0], b.v[1], b.w[0], b.w[1], b.w[2]].every(Number.isFinite)) anomalies.push(where + ': NaN у шара ' + b.num);
    if (Math.abs(b.p[0]) > T.L / 2 + 0.02 || Math.abs(b.p[1]) > T.W / 2 + 0.02) anomalies.push(where + ': шар ' + b.num + ' за полем ' + b.p.map(v => v.toFixed(3)).join(','));
  }
  const on = sim.balls.filter(b => b.on);
  for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
    const d = Math.hypot(on[i].p[0] - on[j].p[0], on[i].p[1] - on[j].p[1]);
    if (d < 2 * R - 0.0005) anomalies.push(where + ': шары ' + on[i].num + ' и ' + on[j].num + ' друг в друге на ' + ((2 * R - d) * 1000).toFixed(2) + ' мм');
  }
}

function shoot(sim: Sim, m: Match, striker: number, angle: number, power: number, a: number, b: number, elev: number, where: string): ReturnType<Match['afterShot']> {
  const rec = new ShotRecorder(sim, striker);
  sim.strike(striker, angle, power, a, b, { elev });
  let e0 = energy(sim), t = 0;
  let seenEv = sim.events.length;
  while (sim.isMoving() && t < 60) {
    sim.advance(DT); t += DT; rec.capture(sim);
    // после касаний энергия не должна расти (трение и удары только отнимают)
    if (sim.events.length !== seenEv) {
      const e1 = energy(sim);
      if (e1 > e0 * 1.0005 + 1e-6) anomalies.push(where + ': энергия выросла на ' + ((e1 / e0 - 1) * 100).toFixed(3) + '% (' + sim.events.slice(seenEv).map(e => e.type).join(',') + ')');
      seenEv = sim.events.length;
    }
    e0 = Math.min(e0, energy(sim));
  }
  if (t >= 60) anomalies.push(where + ': удар не закончился за 60 с');
  sim.settle();
  checkTable(sim, where);
  return m.afterShot(sim, rec.finish());
}

const t00 = performance.now();
for (let f = 0; f < frames; f++) {
  const sim = new Sim();
  const m = new Match({ names: ['A', 'B'], seed: seed0 * 1000 + f });
  m.startFrame(sim);
  let turn = 0;
  while (m.phase !== 'frame-over' && m.phase !== 'match-over' && turn < 400) {
    turn++;
    const who = m.phase === 'penalty' || m.phase === 'foul-choice' || m.phase === 'break-choice' ? (m.offender === 0 ? 1 : 0) : m.current;
    const st: BotState = { params: {}, snapshot: sim.snapshot(), rule: m.rule, level: levels[who], seed: seed0 * 7919 + f * 131 + turn, me: m.score[who], opp: m.score[who === 0 ? 1 : 0], target: m.target, breakBall: m.breakBall };
    const where = 'партия ' + (f + 1) + ', ход ' + turn;
    if (m.phase === 'penalty') { m.takePenalty(sim, pickPenaltyBall(st)); continue; }
    if (m.phase === 'foul-choice') { m.chooseAfterFoul(decideAfterFoul(st)); continue; }
    if (m.phase === 'break-choice') { m.chooseAfterBadBreak(sim, decideAfterBadBreak(st)); continue; }
    const isBreak = m.phase === 'break';
    // самый простой удар, что был на столе (до удара)
    const bestRef = isBreak ? 0 : enumerate(sim, pocketAims(sim), REF_SIGMA, true, false).reduce((mx, c) => Math.max(mx, c.p), 0);
    const t0 = performance.now();
    const s = isBreak ? planBreak(st) : planShot(st);
    const dt = performance.now() - t0;
    const me = S[m.current];
    me.think.push(dt); me.work.push(s.work);
    if (s.place) { const b = sim.balls[s.striker]; b.p = [s.place[0], s.place[1]]; }
    const before = m.score[m.current];
    const cur = m.current;
    const v = shoot(sim, m, s.striker, s.angle, s.power, s.a, s.b, s.elev, where);
    const got = m.score[cur] - before;
    if (isBreak) { me.breaks++; if (v.foul) me.breakFouls++; if (got > 0) me.breakPots++; }
    else {
      me.shots++;
      if (s.plan === 'отыгрыш') me.safeties++;
      if (s.plan.startsWith('дуплет')) { me.banks++; if (got > 0 && !v.foul) me.bankPots++; }
      if (s.plan.startsWith('свояк')) { me.owns++; if (got > 0 && !v.foul) me.ownPots++; }
      if (s.info) me.picks.push({ cut: s.info.cutDeg, d1: s.info.d1, d2: s.info.d2, kind: s.info.kind, pot: got > 0 && !v.foul,
        pRef: potChance(s.info.tol, s.info.kind, s.info.cosCut, REF_SIGMA, s.info.elev), bestRef });
      if (v.foul) { me.fouls++; if (process.env.DEBUG) console.log('   нарушение', levels[cur], '| план:', s.plan, '| P≈', s.pPot.toFixed(2), '| сила', s.power.toFixed(2), '|', v.reason); }
      else if (got > 0) { me.pots++; me.points += got; }
      else if (s.plan !== 'отыгрыш') me.misses++;
    }
  }
  const w = m.frameWinner;
  if (w !== null) S[w].wins++;
  console.log('партия', f + 1, 'счёт', m.score.join(':'), 'ходов', turn, '(' + ((performance.now() - t00) / 1000).toFixed(0) + ' с)');
}
const avg = (a: number[]): number => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const max = (a: number[]): number => (a.length ? Math.max(...a) : 0);
for (const i of [0, 1] as const) {
  const s = S[i];
  console.log(`\n${'AB'[i]} (${levels[i]}): побед ${s.wins}; удары ${s.shots}: забил ${s.pots} (${(100 * s.pots / Math.max(1, s.shots - s.safeties)).toFixed(0)}% попыток), очков ${s.points}, промахов ${s.misses}, нарушений ${s.fouls}, отыгрышей ${s.safeties}`);
  console.log(`   дуплетов ${s.banks} (забил ${s.bankPots}), свояков ${s.owns} (забил ${s.ownPots})`);
  const pk = s.picks, n = Math.max(1, pk.length), pct = (k: number): string => (100 * k / n).toFixed(0) + '%';
  const bucket = (lo: number, hi: number): string => { const b = pk.filter(x => x.kind !== 'bank' && x.cut >= lo && x.cut < hi); return pct(b.length) + ' (забил ' + b.filter(x => x.pot).length + '/' + b.length + ')'; };
  const hang = pk.filter(x => x.d2 < 0.15), med = (a: number[]): number => { const z = [...a].sort((x, y) => x - y); return z.length ? z[Math.floor(z.length / 2)] : 0; };
  console.log(`   выбор: прямые до 15° ${bucket(0, 15)}, 15–40° ${bucket(15, 40)}, 40–60° ${bucket(40, 60)}, 60–70° ${bucket(60, 70)}, тоньше 70° ${bucket(70, 91)}`);
  const tier = (lo: number, hi: number): string => { const b = pk.filter(x => x.pRef >= lo && x.pRef < hi); return pct(b.length) + ' (забил ' + b.filter(x => x.pot).length + '/' + b.length + ')'; };
  const odd = pk.filter(x => x.bestRef >= 0.9 && x.pRef < 0.7);
  console.log(`   трудность выбранного (шанс у сильного человека): простые ≥90% ${tier(0.9, 2)}, средние 60–90% ${tier(0.6, 0.9)}, трудные <60% ${tier(0, 0.6)}`);
  console.log(`   взял трудный (<70%), когда был простой (≥90%): ${odd.length} из ${pk.length}`);
  console.log(`   подставки (шар ближе 15 см к лузе) ${pct(hang.length)} (забил ${hang.filter(x => x.pot).length}/${hang.length}); медиана пути битка ${med(pk.map(x => x.d1)).toFixed(2)} м, шара до лузы ${med(pk.map(x => x.d2)).toFixed(2)} м`);
  console.log(`   разбои ${s.breaks}: с забитым ${s.breakPots}, неправильных ${s.breakFouls}; думал в среднем ${avg(s.think).toFixed(0)} мс (макс ${max(s.think).toFixed(0)}), шагов в среднем ${avg(s.work).toFixed(0)}`);
}
console.log('\nНеполадки физики:', anomalies.length ? '\n' + [...new Set(anomalies)].slice(0, 40).join('\n') : 'нет');
