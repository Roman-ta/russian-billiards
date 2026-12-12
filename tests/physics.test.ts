// Проверка физики на известных эффектах бильярда и на замечаниях чемпиона.
// Значения в сообщениях — что получилось на самом деле; при провале видно, насколько промах.

import { describe, expect, it } from 'vitest';
import {
  DT, Sim, defaultParams, miscueOutcome, miscueRisk, mulberry32, predictShot, rackPositions,
  type Ball, type PhysicsParams, type Vec2
} from '../src/physics';

const R = 0.034;
const deg = (r: number) => r * 180 / Math.PI;
const ang = (v: Vec2) => Math.atan2(v[1], v[0]);
const sim1 = (p?: Partial<PhysicsParams>) => new Sim(p || defaultParams());
const speed = (b: Ball) => Math.hypot(b.v[0], b.v[1]);
function runUntil(s: Sim, pred: () => boolean, maxT = 20) { const end = s.time + maxT; while (s.time < end && !pred()) s.advance(DT); }
function rolling(s: Sim, b: Ball, vx: number, vy: number) { b.v = [vx, vy]; b.w = [-vy / s.R, vx / s.R, 0]; }
const hitBall = (s: Sim) => s.events.some(e => e.type === 'ball');

describe('Базовые правила бильярда', () => {
  it('удар в центр: после скольжения шар катится с 5/7 скорости', () => {
    const s = sim1(); s.addBall(0, -1, 0);
    const info = s.strike(0, 0, 0.4, 0, 0);
    runUntil(s, () => s.ballState(s.balls[0]) === 2);
    const k = speed(s.balls[0]) / info.ballSpeed;
    expect(Math.abs(k - 5 / 7), 'доля скорости ' + k.toFixed(4)).toBeLessThan(0.01);
  });

  it('клапштос в лоб: биток останавливается', () => {
    const s = sim1(); s.addBall(0, 0, 0); s.addBall(1, 2 * R + 0.0005, 0);
    const info = s.strike(0, 0, 0.4, 0, 0);
    runUntil(s, () => hitBall(s), 1);
    expect(speed(s.balls[0]) / info.ballSpeed).toBeLessThan(0.05);
  });

  it('накат в лоб: биток идёт следом с ~0,27–0,31 скорости', () => {
    const s = sim1(); const a = s.addBall(0, -0.5, 0); s.addBall(1, 0, 0);
    rolling(s, a, 2.0, 0);
    runUntil(s, () => hitBall(s), 5);
    const vCue = speed(s.balls[1]) / ((1 + s.P.eBall) / 2);
    runUntil(s, () => s.ballState(s.balls[0]) === 2, 3);
    const k = speed(s.balls[0]) / vCue;
    expect(k, k.toFixed(3)).toBeGreaterThan(0.25);
    expect(k, k.toFixed(3)).toBeLessThan(0.315);
  });

  it('оттяжка: биток возвращается назад', () => {
    const s = sim1(); s.addBall(0, -0.6, 0); s.addBall(1, 0, 0);
    s.strike(0, 0, 0.5, 0, -0.45);
    runUntil(s, () => hitBall(s), 5);
    s.run(10);
    expect(s.balls[0].p[0]).toBeLessThan(-0.2);
  });

  it('правило 30°: катящийся биток при ударе в пол-шара', () => {
    const s = sim1(); const a = s.addBall(0, -0.8, 0); s.addBall(1, 0, R);
    rolling(s, a, 2.0, 0);
    runUntil(s, () => hitBall(s), 5);
    runUntil(s, () => s.ballState(s.balls[0]) !== 1, 3);
    const dc = Math.abs(deg(ang(s.balls[0].v)));
    expect(dc, dc.toFixed(1) + '°').toBeGreaterThan(28);
    expect(dc, dc.toFixed(1) + '°').toBeLessThan(36);
  });

  it('правило 90°: клапштос уходит почти по касательной, прицельный отбрасывает в сторону битка', () => {
    const s = sim1(); s.addBall(0, 0, 0);
    const cut = 30 * Math.PI / 180;
    s.addBall(1, 2 * R * Math.cos(cut) + 0.0004, -2 * R * Math.sin(cut));
    s.strike(0, 0, 0.25, 0, 0);
    runUntil(s, () => hitBall(s), 1);
    const offTangent = 60 - deg(ang(s.balls[0].v)), throwDeg = deg(ang(s.balls[1].v)) + 30;
    expect(offTangent, 'отклонение от касательной ' + offTangent.toFixed(1) + '°').toBeGreaterThan(0.5);
    expect(offTangent).toBeLessThan(6);
    expect(throwDeg, 'отброс ' + throwDeg.toFixed(2) + '°').toBeGreaterThan(1.5);
    expect(throwDeg).toBeLessThan(6);
  });
});

describe('Борта', () => {
  it('лобовой отскок без вращения', () => {
    const s = sim1(); const b = s.addBall(0, 0.8, s.T.W / 2 - R - 0.002);
    b.v = [0, 1.0];
    runUntil(s, () => s.events.some(e => e.type === 'cushion'), 1);
    const r = -s.balls[0].v[1];
    expect(r, r.toFixed(3)).toBeGreaterThan(0.6);
    expect(r).toBeLessThan(0.85);
  });

  it('катящийся шар в борт под 45°: после отскока траектория загибается вдоль борта', () => {
    const s = sim1(); const b = s.addBall(0, 0.5, 0.3);
    rolling(s, b, 1.5 * Math.SQRT1_2, 1.5 * Math.SQRT1_2);
    runUntil(s, () => s.events.some(e => e.type === 'cushion'), 5);
    const a1 = deg(Math.atan2(Math.abs(b.v[0]), -b.v[1]));
    runUntil(s, () => s.ballState(b) !== 1, 3);
    const a2 = deg(Math.atan2(Math.abs(b.v[0]), -b.v[1]));
    expect(a2, 'сразу ' + a1.toFixed(1) + '°, потом ' + a2.toFixed(1) + '°').toBeGreaterThan(a1);
  });
});

describe('Лузы', () => {
  const P = defaultParams(), L = P.tableLength, W = P.tableWidth, d = Math.SQRT1_2;
  const rail = (v: number) => { const s = sim1(); const b = s.addBall(0, L / 2 - 0.35, W / 2 - s.T.Dc - 0.0002); rolling(s, b, v, 0); s.run(30); return !b.on; };
  const diag = (v: number, off: number) => { const s = sim1(); const b = s.addBall(0, L / 2 - 0.35 - off * d, W / 2 - 0.35 + off * d); rolling(s, b, v * d, v * d); s.run(30); return !b.on; };
  const side = (v: number, a: number) => { const s = sim1(); const r = a * Math.PI / 180; const b = s.addBall(0, -Math.sin(r) * 0.4, W / 2 - Math.cos(r) * 0.4); rolling(s, b, v * Math.sin(r), v * Math.cos(r)); s.run(30); return !b.on; };
  const tolerance = (v: number) => { let t = 0; for (let o = 0; o <= 0.025; o += 0.0005) { if (diag(v, o)) t = o; else break; } return t * 1000; };

  it('угловая: прямо по оси заходит', () => expect(diag(1.5, 0)).toBe(true));

  it('угловая: бортовой вдоль борта не падает ни на какой скорости', () => {
    for (const v of [0.3, 0.5, 0.8, 1.2, 2, 3, 5]) expect(rail(v), v + ' м/с').toBe(false);
  });

  it('угловая: допуск по смещению от оси 5–9 мм', () => {
    for (const v of [1, 4]) {
      const t = tolerance(v);
      expect(t, v + ' м/с: ' + t.toFixed(1) + ' мм').toBeGreaterThanOrEqual(5);
      expect(t).toBeLessThanOrEqual(9);
    }
  });

  it('средняя: принимает до 40°, под 45° — нет', () => {
    for (const a of [0, 15, 30, 40]) expect(side(0.8, a), a + '°').toBe(true);
    expect(side(0.8, 45)).toBe(false);
  });

  it('бортовой со скрина чемпиона не падает ни с каким винтом', () => {
    let drops = 0;
    for (const p of [0.2, 0.3, 0.45, 0.7, 0.95]) for (const [a, b] of [[0, 0], [0, 0.3], [0, -0.47], [0.3, 0.3], [-0.3, 0.3]]) {
      const s = sim1(), Dc = s.T.Dc;
      const ob: Vec2 = [L / 2 - 0.70, -W / 2 + Dc + 0.0002], cb: Vec2 = [ob[0] - 0.414, ob[1] + 0.0475];
      s.addBall(0, cb[0], cb[1]); s.addBall(5, ob[0], ob[1]);
      s.strike(0, Math.atan2(ob[1] - cb[1], ob[0] - 2 * R - cb[0]), p, a, b);
      s.run(30);
      if (!s.balls[1].on) drops++;
    }
    expect(drops, 'упал в ' + drops + ' из 25').toBe(0);
  });
});

describe('Разбой и детерминизм', () => {
  const breakShot = () => {
    const s = sim1();
    const rack = rackPositions(s.P, 7);
    s.addBall(0, -s.T.L / 4, 0);
    for (const r of rack) s.addBall(r.num, r.x, r.y, r.q);
    s.strike(0, Math.atan2(rack[0].y, rack[0].x + s.T.L / 4), 0.85, 0, 0.05);
    s.run(60);
    return s;
  };

  it('шары не налезают друг на друга и не вылетают со стола', () => {
    const s = breakShot();
    const on = s.balls.filter(b => b.on);
    let overlaps = 0;
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
      if (Math.hypot(on[i].p[0] - on[j].p[0], on[i].p[1] - on[j].p[1]) < 2 * R - 1e-5) overlaps++;
    }
    expect(overlaps).toBe(0);
    expect(on.filter(b => Math.abs(b.p[0]) > s.T.L / 2 || Math.abs(b.p[1]) > s.T.W / 2).length).toBe(0);
  });

  it('повтор удара даёт тот же результат', () => {
    const A = breakShot(), B = breakShot();
    expect(A.balls.every((b, i) => b.p[0] === B.balls[i].p[0] && b.p[1] === B.balls[i].p[1] && b.on === B.balls[i].on)).toBe(true);
  });

  it('эталонные удары: физика не меняется без нужды', () => {
    // Если физику меняли намеренно, обновите эталон: npx vitest run -u
    const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
    const s = breakShot();
    const cut = sim1(); cut.addBall(0, -0.9, 0.1); cut.addBall(3, 0.2, 0.25);
    cut.strike(0, Math.atan2(0.25 - 0.1 - 0.03, 1.1), 0.55, 0.2, -0.35); cut.run(60);
    expect({
      'разбой': s.balls.map(b => [b.num, b.on ? r6(b.p[0]) : 'луза ' + b.pocket, b.on ? r6(b.p[1]) : '']),
      'резка с оттяжкой и винтом': cut.balls.map(b => [b.num, b.on ? r6(b.p[0]) : 'луза ' + b.pocket, b.on ? r6(b.p[1]) : ''])
    }).toMatchSnapshot();
  });
});

describe('Удар кием', () => {
  it('снос: правый винт уводит биток влево', () => {
    const s = sim1(); s.addBall(0, -1, 0);
    s.strike(0, 0, 0.4, 0.3, 0, { elev: 0 });
    expect(deg(ang(s.balls[0].v))).toBeGreaterThan(0.05);
  });

  it('массе: поднятый кий с правым винтом закручивает биток вправо', () => {
    const lat = (el: number) => {
      const t = new Sim({ ...defaultParams(), tableLength: 14 }); t.addBall(0, -1, 0); t.strike(0, 0, 0.3, 0.3, 0, { elev: el });
      while (t.balls[0].p[0] < 0.5 && t.isMoving()) t.advance(DT);
      return t.balls[0].p[1];
    };
    expect(lat(25)).toBeLessThan(lat(0) - 0.01);
  });

  /** Откат битка назад после удара в лоб: биток в dist от прицельного, точка удара mm ниже центра */
  const drawBack = (dist: number, power: number, mm: number): number => {
    const t = new Sim({ ...defaultParams(), tableLength: 30 }); t.addBall(0, -dist, 0); t.addBall(1, 0, 0); t.strike(0, 0, power, 0, -mm / 34);
    let cx: number | null = null;
    while (t.isMoving() && t.time < 60) { t.advance(DT); if (cx === null && hitBall(t)) { cx = t.balls[0].p[0]; t.balls[1].on = false; } }
    return (cx ?? 0) - t.balls[0].p[0];
  };

  it('оттяжка живёт на средней силе', () => {
    const mid = drawBack(0.9, 0.45, 17);
    expect(mid, 'откат на средней силе ' + mid.toFixed(2) + ' м').toBeGreaterThan(0.1);
  });

  it('оттяжка на второй линии (10 мм): чем сильнее удар, тем дальше откат (замечание чемпиона 11.12.2026)', () => {
    // раньше на силе выше ~65 % вращения становилось меньше, и откат пропадал: «оттяжка вообще не тянет»
    const back = [0.5, 0.6, 0.7, 0.8, 0.9].map(p => drawBack(0.6, p, 10));
    const txt = back.map(b => b.toFixed(2)).join(' / ') + ' м';
    for (let k = 1; k < back.length; k++) expect(back[k], 'откат растёт с силой: ' + txt).toBeGreaterThan(back[k - 1]);
    expect(back[2], 'на 70 % биток тянет: ' + txt).toBeGreaterThan(1.0);
    const max = drawBack(0.6, 1.0, 10);
    expect(max, 'на максимальной не бесконечна: ' + max.toFixed(2) + ' м').toBeLessThan(3);
  });

  it('удар сверху в центр: стол добавляет накат, оттяжка слабее', () => {
    const sd = (el: number, b: number) => { const t = sim1(); t.addBall(0, 0, 0); t.strike(0, 0, 0.5, 0, b, { elev: el }); return t.balls[0].w[1] * R / t.balls[0].v[0]; };
    expect(sd(25, 0)).toBeGreaterThan(0.1);
    expect(sd(25, -0.3)).toBeGreaterThan(sd(2, -0.3));
  });
});

describe('Кий над столом', () => {
  const W = defaultParams().tableWidth;

  it('шар вплотную позади: бьём «с горы», доступен только верх шара', () => {
    const s = sim1(); s.addBall(0, 0, 0); s.addBall(1, -2 * R - 0.001, 0);
    const e = s.cueElevation(0, 0, 0, 0).elevDeg, z = s.reachZone(0, 0, 0.5);
    expect(e, 'центр требует ' + e.toFixed(0) + '°').toBeGreaterThan(30);
    expect(z.bmin[12] * 34, 'доступно от ' + (z.bmin[12] * 34).toFixed(1) + ' мм').toBeGreaterThan(8);
  });

  it('свободный удар: обычный подъём, доступен весь круг', () => {
    const s = sim1(); s.addBall(0, 0, 0);
    expect(s.cueElevation(0, 0, 0, -0.5).elevDeg).toBeLessThan(3);
    expect(s.reachZone(0, 0, 0.5).limited).toBe(false);
  });

  it('биток прижат к борту, бьём от борта: оттяжка недоступна', () => {
    const s = sim1(); s.addBall(0, -0.5, -W / 2 + s.T.Dc + 0.0002);
    const z = s.reachZone(0, Math.PI / 2, 0.5);
    expect(z.limited).toBe(true);
    expect(z.bmin[12]).toBeGreaterThanOrEqual(0);
  });

  it('биток в 10 см от борта: доступен весь круг', () => {
    const s = sim1(); s.addBall(0, -0.5, -W / 2 + s.T.Dc + 0.1);
    expect(s.reachZone(0, Math.PI / 2, 0.5).limited).toBe(false);
  });
});

describe('Киксы', () => {
  it('свободный удар до 16 мм — без кикса', () => {
    expect(miscueRisk(0.44, 1, 2)).toBe(0);
    expect(miscueRisk(0.47, 1, 2)).toBe(0);
  });
  it('у края круга на силе — небольшой риск', () => {
    const r = miscueRisk(0.5, 1, 2);
    expect(r).toBeGreaterThan(0.03);
    expect(r).toBeLessThan(0.15);
  });
  it('кий поднят над шарами — риск высокий', () => expect(miscueRisk(0.27, 0.8, 35)).toBeGreaterThan(0.25));
  it('кикс при оттяжке не уводит биток вбок', () => {
    const rnd = mulberry32(5);
    let maxDev = 0;
    for (let k = 0; k < 200; k++) maxDev = Math.max(maxDev, Math.abs(miscueOutcome(0, -0.5, rnd).dev));
    expect(maxDev).toBeLessThan(0.5);
  });
});

describe('Прогон удара (линии прицела, бот)', () => {
  it('предсказывает, упадёт ли прицельный, так же, как настоящий удар', () => {
    const P = defaultParams(), L = P.tableLength, W = P.tableWidth, d = Math.SQRT1_2;
    const O: Vec2 = [L / 2 - d * 0.7, W / 2 - d * 0.7], G: Vec2 = [O[0] - d * 2 * R, O[1] - d * 2 * R];
    let pots = 0;
    for (let k = -6; k <= 6; k++) for (const b of [-0.4, 0, 0.4]) {
      const a0 = 75 * Math.PI / 180, C: Vec2 = [G[0] - Math.cos(a0) * 0.9, G[1] - Math.sin(a0) * 0.9];
      const aim = Math.atan2(G[1] - C[1], G[0] - C[0]) + k * 0.04 * Math.PI / 180;
      const s = sim1(); s.addBall(0, C[0], C[1]); s.addBall(12, O[0], O[1]);
      const pr = predictShot(s, sim1(), 0, aim, 0.35, 0, b, 2, 6);
      s.strike(0, aim, 0.35, 0, b, { elev: 2 }); s.run(30);
      const real = s.balls[1].on ? -1 : s.balls[1].pocket;
      if (real >= 0) pots++;
      expect(pr.obPocket, 'прицел ' + k + ', винт ' + b).toBe(real);
    }
    expect(pots).toBeGreaterThan(0);
  });

  it('путь битка после удара: с оттяжкой назад, с накатом вперёд', () => {
    const s = sim1(); s.addBall(0, -0.6, 0); s.addBall(1, 0, 0);
    const endX = (b: number) => { const pr = predictShot(s, sim1(), 0, 0, 0.45, 0, b, 2, 6); return pr.cb[pr.cb.length - 1][0]; };
    expect(endX(-0.45)).toBeLessThan(-0.1);
    expect(endX(0.45)).toBeGreaterThan(0.1);
  });

  it('короткие линии: путь после соударения обрезается по длине', () => {
    const s = sim1(); s.addBall(0, -0.6, 0.05); s.addBall(1, 0, 0);
    const pr = predictShot(s, sim1(), 0, 0, 0.6, 0, 0, 2, 6, 0.25);
    const len = (pts: Vec2[], from: number) => { let l = 0; for (let k = from + 1; k < pts.length; k++) l += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return l; };
    expect(len(pr.obPath ?? [], 0)).toBeLessThan(0.3);
    expect(len(pr.cb, pr.markIdx)).toBeLessThan(0.3);
    expect(pr.obPocket).toBe(-1);
  });
});
