// Бот: повторяемость, простые шары забивает, удары законные, разбой из дома, решения после нарушения

import { describe, expect, it } from 'vitest';
import { DT, Sim, type Snapshot } from '../src/physics';
import { Match, ShotRecorder, judgeShot, kitchenLineX } from '../src/game';
import { decideAfterFoul, pickPenaltyBall, planBreak, planShot, type BotState, type BotShot } from '../src/bot';

function stateOf(sim: Sim, over: Partial<BotState> = {}): BotState {
  return { params: {}, snapshot: sim.snapshot(), rule: 'fbsr2025', level: 'champion', seed: 7, me: 0, opp: 0, target: 8, ...over };
}

/** Сыграть удар бота на столе, как это делает экран */
function play(sim: Sim, s: BotShot): { potted: number[]; legal: boolean } {
  if (s.place) sim.balls[s.striker].p = [s.place[0], s.place[1]];
  const rec = new ShotRecorder(sim, s.striker);
  sim.strike(s.striker, s.angle, s.power, s.a, s.b, { elev: s.elev });
  while (sim.isMoving()) { sim.advance(DT); rec.capture(sim); }
  sim.settle();
  const j = judgeShot(rec.finish(), 'fbsr2025');
  return { potted: j.potted, legal: j.contact && j.completed };
}

/** Два шара: прямой шар в угол (биток в 60 см за прицельным, прицельный в 40 см от лузы) */
function straightShot(): Sim {
  const sim = new Sim(), T = sim.T, d = Math.SQRT1_2;
  const K: [number, number] = [T.L / 2, T.W / 2];
  sim.addBall(0, K[0] - d * 1.0, K[1] - d * 1.0);
  sim.addBall(5, K[0] - d * 0.4, K[1] - d * 0.4);
  sim.addBall(9, -1, -0.5);
  return sim;
}

describe('бот', () => {
  it('при том же seed решает так же', () => {
    const sim = straightShot();
    const a = planShot(stateOf(sim, { level: 'master' })), b = planShot(stateOf(sim, { level: 'master' }));
    expect(b).toEqual(a);
  });

  it('прямой шар в угол забивает, удар законный', () => {
    const sim = straightShot();
    const s = planShot(stateOf(sim));
    expect(s.pPot).toBeGreaterThan(0.8);
    const r = play(sim, s);
    expect(r.legal).toBe(true);
    expect(r.potted.length).toBeGreaterThan(0);
  });

  it('после разбоя каждый уровень бьёт законно, чемпион забивает', () => {
    const sim = new Sim(), m = new Match({ names: ['a', 'b'], seed: 3 });
    m.startFrame(sim);
    const cb = sim.balls[0], apex = sim.balls.filter(b => b.num > 0).reduce((x, y) => (y.p[0] < x.p[0] ? y : x));
    sim.strike(0, Math.atan2(apex.p[1] - cb.p[1], apex.p[0] - cb.p[0]), 0.9, 0, 0);
    sim.run();
    const snap: Snapshot = sim.snapshot();
    let champPots = 0;
    for (const level of ['novice', 'amateur', 'master', 'champion'] as const) {
      const t = new Sim(); t.restore(snap);
      const r = play(t, planShot(stateOf(t, { level, seed: 11 })));
      if (level === 'champion' && r.potted.length) champPots++;
      if (level === 'master' || level === 'champion') expect(r.legal).toBe(true);
    }
    expect(champPots).toBe(1);
  });

  it('разбивает из дома и разбой правильный', () => {
    const sim = new Sim(), m = new Match({ names: ['a', 'b'], seed: 9 });
    m.startFrame(sim);
    const s = planBreak(stateOf(sim, { level: 'master', breakBall: m.breakBall }));
    expect(s.place).toBeDefined();
    expect(s.place![0]).toBeLessThan(kitchenLineX(sim.P));
    if (s.place) sim.balls[s.striker].p = [s.place[0], s.place[1]];
    const rec = new ShotRecorder(sim, s.striker);
    sim.strike(s.striker, s.angle, s.power, s.a, s.b, { elev: s.elev });
    while (sim.isMoving()) { sim.advance(DT); rec.capture(sim); }
    const v = m.afterShot(sim, rec.finish());
    expect(v.foul).toBe(false);
  });

  it('штрафной шар — со стола; после нарушения решает, бить ли самому', () => {
    const sim = straightShot();
    const id = pickPenaltyBall(stateOf(sim, { level: 'master' }));
    expect(sim.balls[id].on).toBe(true);
    // прямой шар в угол стоит — бот бьёт сам
    expect(decideAfterFoul(stateOf(sim, { level: 'master' }))).toBe('self');
  });
});
