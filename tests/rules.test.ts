// Судейство американки: условия правильно завершённого удара (п. 20), разбой, ход партии, выставление шаров.

import { describe, expect, it } from 'vitest';
import { DT, Sim, defaultParams, type RailId, type Vec2 } from '../src/physics';
import {
  Match, ShotRecorder, judgeBreak, judgeShot, rackSpots, respot, type ShotEvent, type ShotRecord
} from '../src/game';

// ---- запись удара вручную ----
let t = 0;
const C = (a: number, b: number, pa: Vec2 = [-0.5, 0.1], pb: Vec2 = [-0.43, 0.1]): ShotEvent => ({ k: 'contact', a, b, pa, pb, t: t++ });
const Rl = (ball: number, rail: RailId, jaw = false): ShotEvent => ({ k: 'rail', ball, rail, jaw, t: t++ });
const X = (ball: number): ShotEvent => ({ k: 'cross', ball, t: t++ });
const Pt = (ball: number, pocket = 0): ShotEvent => ({ k: 'pot', ball, pocket, t: t++ });
const rec = (events: ShotEvent[], frozen: Array<RailId | -1> = [-1, -1, -1, -1, -1]): ShotRecord =>
  ({ striker: 0, frozen, onBefore: frozen.map(() => true), events });
const ok = (r: ShotRecord) => judgeShot(r, 'fbsr2025').completed;

describe('Правильно завершённый удар (ФБСР 2025)', () => {
  it('биток не коснулся шара — нарушение', () => {
    const j = judgeShot(rec([Rl(0, 0), Rl(0, 2)]), 'fbsr2025');
    expect(j.contact).toBe(false);
    expect(j.completed).toBe(false);
  });
  it('(1) шар забит', () => expect(ok(rec([C(0, 1), Pt(1)]))).toBe(true));
  it('один борт после соударения — мало', () => expect(ok(rec([C(0, 1), Rl(1, 0)]))).toBe(false));
  it('(2а) от борта до другого борта', () => expect(ok(rec([C(0, 1), Rl(1, 0), Rl(1, 2)]))).toBe(true));
  it('дважды тот же борт — не другой борт', () => expect(ok(rec([C(0, 1), Rl(1, 0), Rl(1, 0)]))).toBe(false));
  it('борт до соударения не считается', () => expect(ok(rec([Rl(0, 3), C(0, 1), Rl(1, 2)]))).toBe(false));
  it('биток тоже может выполнить условие', () => expect(ok(rec([C(0, 1), Rl(0, 0), Rl(0, 2)]))).toBe(true));
  it('(2б) от борта до шара, стоящего у другого борта', () => {
    expect(ok(rec([C(0, 1), Rl(1, 0), C(1, 2)], [-1, -1, 2, -1, -1]))).toBe(true);
    expect(ok(rec([C(0, 1), Rl(1, 0), C(1, 2)], [-1, -1, 0, -1, -1]))).toBe(false);
  });
  it('шар у борта, сдвинутый раньше, уже не «стоит у борта»', () => {
    expect(ok(rec([C(0, 2), C(0, 1), Rl(1, 0), C(1, 2)], [-1, -1, 2, -1, -1]))).toBe(false);
  });
  it('(2в) от борта довёл шар до другого борта', () => {
    expect(ok(rec([C(0, 1), Rl(1, 0), C(1, 2), Rl(2, 3)]))).toBe(true);
    expect(ok(rec([C(0, 1), Rl(1, 0), C(1, 2), Rl(2, 0)]))).toBe(false);
  });
  it('(2г) от борта довёл шар до шара у другого борта', () => {
    expect(ok(rec([C(0, 1), Rl(1, 0), C(1, 2), C(2, 3)], [-1, -1, -1, 2, -1]))).toBe(true);
  });
  it('(3а) пересёк центральную линию, затем борт', () => expect(ok(rec([C(0, 1), X(1), Rl(1, 0)]))).toBe(true));
  it('только пересёк центральную линию — мало', () => expect(ok(rec([C(0, 1), X(1)]))).toBe(false));
  it('(3б) пересёк линию и коснулся шара у борта', () => expect(ok(rec([C(0, 1), X(1), C(1, 2)], [-1, -1, 1, -1, -1]))).toBe(true));
  it('(3в) пересёк линию и довёл шар до борта', () => expect(ok(rec([C(0, 1), X(1), C(1, 2), Rl(2, 1)]))).toBe(true));
  it('(3г) пересёк линию и довёл шар до шара у борта', () => {
    expect(ok(rec([C(0, 1), X(1), C(1, 2), C(2, 3)], [-1, -1, -1, 0, -1]))).toBe(true);
  });
  it('(4а) от борта через центральную линию', () => expect(ok(rec([C(0, 1), Rl(1, 0), X(1)]))).toBe(true));
  it('(4б) от борта перекатил шар через линию', () => expect(ok(rec([C(0, 1), Rl(1, 0), C(1, 2), X(2)]))).toBe(true));
  it('(4в) от борта коснулся шара за центральной линией', () => {
    expect(ok(rec([C(0, 1), Rl(1, 0), C(1, 2, [-0.02, 0], [0.048, 0])]))).toBe(true);
    expect(ok(rec([C(0, 1), Rl(1, 0), C(1, 2, [-0.09, 0], [-0.022, 0])]))).toBe(false);
  });
  it('(4г) от борта довёл шар до шара за центральной линией', () => {
    expect(ok(rec([C(0, 1), Rl(1, 0), C(1, 2), C(2, 3, [-0.03, 0], [0.04, 0])]))).toBe(true);
  });
  it('порядок событий: разные шары по одному борту — нарушение', () => {
    expect(ok(rec([C(0, 1), Rl(1, 0), Rl(0, 2)]))).toBe(false);
  });
});

describe('Упрощённое правило', () => {
  it('после соударения шар коснулся борта — правильно', () => expect(judgeShot(rec([C(0, 1), Rl(1, 0)]), 'simple').completed).toBe(true));
  it('никто не дошёл до борта — нарушение', () => expect(judgeShot(rec([C(0, 1)]), 'simple').completed).toBe(false));
});

describe('Разбой (п. 12.1)', () => {
  it('забит шар', () => expect(judgeBreak(rec([C(0, 1), Pt(4)])).completed).toBe(true));
  it('три разных шара коснулись бортов', () => expect(judgeBreak(rec([C(0, 1), Rl(1, 2), Rl(2, 2), Rl(0, 3)])).completed).toBe(true));
  it('два шара у бортов и третий пересёк центральную линию', () => expect(judgeBreak(rec([C(0, 1), Rl(1, 2), Rl(2, 0), X(3)])).completed).toBe(true));
  it('два шара у бортов, линию пересёк один из них — неправильно', () => expect(judgeBreak(rec([C(0, 1), Rl(1, 2), Rl(2, 0), X(1)])).completed).toBe(false));
  it('без касания пирамиды — неправильно', () => expect(judgeBreak(rec([Rl(0, 2)])).contact).toBe(false));
});

// ---- настоящие удары через физику ----
function shot(s: Sim, striker: number, aim: number, power: number, b = 0): ShotRecord {
  const r = new ShotRecorder(s, striker);
  s.strike(striker, aim, power, 0, b);
  while (s.isMoving() && s.time < 60) { s.advance(DT); r.capture(s); }
  s.settle();
  return r.finish();
}

describe('Запись удара', () => {
  it('пересечение центральной линии записывается один раз', () => {
    const s = new Sim(); s.addBall(0, -0.3, 0.2);
    const r = shot(s, 0, 0, 0.2);
    expect(s.balls[0].p[0]).toBeGreaterThan(0);
    expect(r.events.filter(e => e.k === 'cross').length).toBe(1);
  });
  it('шар, стоявший центром на линии, её не пересекает (примечание 3)', () => {
    const s = new Sim(); s.addBall(0, 0, 0.2);
    const r = shot(s, 0, 0, 0.12);
    expect(r.events.filter(e => e.k === 'cross').length).toBe(0);
  });
  it('шар вплотную к борту узнаётся, номера бортов верные', () => {
    const s = new Sim(); const W = s.T.W, L = s.T.L;
    s.addBall(0, -0.5, 0); s.addBall(1, 0.4, W / 2 - s.T.Dc - 0.0001);
    const r = shot(s, 0, Math.PI, 0.3);
    expect(r.frozen).toEqual([-1, 0]);
    const first = r.events.find(e => e.k === 'rail');
    expect(first && first.k === 'rail' ? first.rail : null).toBe(3);
    const s2 = new Sim(); s2.addBall(0, L / 2 - 0.3, 0);
    const r2 = shot(s2, 0, 0, 0.2);
    const e2 = r2.events.find(e => e.k === 'rail');
    expect(e2 && e2.k === 'rail' ? e2.rail : null).toBe(2);
  });
});

describe('Настоящие удары: судейство', () => {
  it('тихое касание — ни борта, ни линии: нарушение по обоим правилам', () => {
    const s = new Sim(); s.addBall(0, -0.8, 0.3); s.addBall(5, -0.7, 0.3);
    const r = shot(s, 0, 0, 0.08);
    expect(judgeShot(r, 'fbsr2025').contact).toBe(true);
    expect(judgeShot(r, 'fbsr2025').completed).toBe(false);
    expect(judgeShot(r, 'simple').completed).toBe(false);
  });
  it('прицельный пересёк линию и дошёл до борта — правильно', () => {
    const s = new Sim(); s.addBall(0, -0.6, 0); s.addBall(5, -0.3, 0);
    const r = shot(s, 0, 0, 0.5);
    expect(judgeShot(r, 'fbsr2025').completed).toBe(true);
  });
  it('разбой на силе 85 % правильный', () => {
    const s = new Sim(); const m = new Match({ names: ['А', 'Б'], seed: 5 });
    m.startFrame(s);
    const cb = s.balls[0], apex = s.balls.filter(b => b.num > 0).reduce((a, b) => (b.p[0] < a.p[0] ? b : a));
    const r = shot(s, 0, Math.atan2(apex.p[1] - cb.p[1], apex.p[0] - cb.p[0]), 0.85);
    expect(judgeBreak(r).completed).toBe(true);
  });
});

describe('Ход партии', () => {
  const setupMatch = () => {
    const s = new Sim(); const m = new Match({ names: ['Аня', 'Борис'], seed: 11, framesToWin: 2 });
    m.startFrame(s); m.phase = 'play'; m.current = 0;
    return { s, m };
  };
  it('забил — бьёт снова, очко засчитано', () => {
    const { s, m } = setupMatch();
    s.balls[3].on = false;
    const v = m.afterShot(s, { striker: 0, frozen: s.balls.map(() => -1), onBefore: s.balls.map(() => true), events: [C(0, 3), Pt(3)] });
    expect(v.foul).toBe(false);
    expect(m.score).toEqual([1, 0]);
    expect(m.current).toBe(0);
  });
  it('не забил при правильном ударе — ход переходит', () => {
    const { s, m } = setupMatch();
    m.afterShot(s, { striker: 0, frozen: s.balls.map(() => -1), onBefore: s.balls.map(() => true), events: [C(0, 3), Rl(3, 0), Rl(3, 2)] });
    expect(m.current).toBe(1);
    expect(m.phase).toBe('play');
  });
  it('нарушение: шары выставляются, соперник снимает штрафной шар и выбирает, кто бьёт', () => {
    const { s, m } = setupMatch();
    s.balls[3].on = false; s.balls[3].pocket = 1;
    const v = m.afterShot(s, { striker: 0, frozen: s.balls.map(() => -1), onBefore: s.balls.map(() => true), events: [Pt(3)] });
    expect(v.foul).toBe(true);
    expect(s.balls[3].on).toBe(true);
    expect(m.phase).toBe('penalty');
    expect(m.takePenalty(s, 7)).toBe(true);
    expect(s.balls[7].on).toBe(false);
    expect(m.score).toEqual([0, 1]);
    expect(m.phase).toBe('foul-choice');
    m.chooseAfterFoul('give');
    expect(m.current).toBe(0);
    expect(m.phase).toBe('play');
  });
  it('восьмое очко заканчивает партию, затем разбивает другой игрок', () => {
    const { s, m } = setupMatch();
    m.score = [7, 3];
    s.balls[3].on = false;
    m.afterShot(s, { striker: 0, frozen: s.balls.map(() => -1), onBefore: s.balls.map(() => true), events: [C(0, 3), Pt(3)] });
    expect(m.phase).toBe('frame-over');
    expect(m.frames).toEqual([1, 0]);
    const br = m.breaker;
    m.nextFrame(s);
    expect(m.breaker).not.toBe(br);
    expect(m.phase).toBe('break');
    expect(s.balls.filter(b => b.on).length).toBe(16);
  });
  it('штрафное очко тоже может закончить партию', () => {
    const { s, m } = setupMatch();
    m.score = [2, 7];
    m.afterShot(s, { striker: 0, frozen: s.balls.map(() => -1), onBefore: s.balls.map(() => true), events: [] });
    m.takePenalty(s, 9);
    expect(m.phase).toBe('frame-over');
    expect(m.frames).toEqual([0, 1]);
  });
  it('неправильный разбой: штрафной шар, затем перерасстановка неполной пирамидой', () => {
    const s = new Sim(); const m = new Match({ names: ['Аня', 'Борис'], seed: 3 });
    m.startFrame(s);
    const breaker = m.current;
    m.afterShot(s, { striker: 0, frozen: s.balls.map(() => -1), onBefore: s.balls.map(() => true), events: [C(0, 1), Rl(1, 2)] });
    expect(m.phase).toBe('penalty');
    m.takePenalty(s, 5);
    expect(m.phase).toBe('break-choice');
    m.chooseAfterBadBreak(s, 'rerack');
    expect(m.phase).toBe('break');
    expect(m.current).toBe(breaker === 0 ? 1 : 0);
    expect(s.balls.filter(b => b.on).length).toBe(15);
    expect(s.balls[0].p[0]).toBeLessThan(-s.T.L / 4);
  });
});

describe('Расстановка', () => {
  const P = defaultParams(), R = P.ballDiameter / 2;
  it('один шар выставляется на заднюю отметку, следующий — за ним не вплотную', () => {
    const s = new Sim(); s.addBall(0, -1, 0); const a = s.addBall(3, 0, 0); const b = s.addBall(4, 0, 0.5);
    a.on = false; b.on = false;
    respot(s, [a.id, b.id]);
    expect(a.p).toEqual([P.tableLength / 4, 0]);
    expect(b.p[0] - a.p[0]).toBeGreaterThan(2 * R + 0.0009);
    expect(b.p[0] - a.p[0]).toBeLessThan(2 * R + 0.002);
  });
  it('неполная пирамида: нижний ряд заполняется от середины', () => {
    const sp = rackSpots(P, 14, 1);
    const lastRow = sp.slice(10).map(s => Math.round(s.p[1] / (2 * R)));
    expect(lastRow.sort((x, y) => x - y)).toEqual([-2, -1, 0, 1]);
  });
});
