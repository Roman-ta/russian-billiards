// Прогоны удара для бота на той же физике, что и в игре. Каждый прогон начинается из исходной позиции,
// поэтому бот видит последствия удара так же, как их потом покажет стол (физика повторяема).
// Бюджет считается в шагах физики (1 шаг — 1 мс на столе), а не во времени: решения бота одинаковы на любом устройстве.

import { DT, Sim, type PhysicsParams, type Snapshot, type Vec2 } from '../physics';
import { ShotRecorder, judgeBreak, judgeShot, respot, type CompletionRule, type Judgement } from '../game';

export interface Shot {
  striker: number;
  angle: number;
  power: number;
  /** Точка удара: a — вбок (+ вправо), b — по высоте (+ накат), доли радиуса */
  a: number;
  b: number;
  /** Подъём кия, градусы */
  elev: number;
}

export interface Outcome {
  legal: boolean;
  /** Индексы забитых шаров (при нарушении они уже выставлены обратно в end) */
  potted: number[];
  judgement: Judgement;
  /** Позиция после удара */
  end: Snapshot;
}

export class Engine {
  readonly sim: Sim;
  base: Snapshot;
  steps = 0;

  constructor(params: Partial<PhysicsParams>, base: Snapshot, readonly budget: number) {
    this.sim = new Sim(params);
    this.base = base;
    this.sim.restore(base);
  }

  get spent(): boolean { return this.steps >= this.budget; }
  /** Доля потраченного бюджета */
  get used(): number { return this.steps / this.budget; }

  /** Вернуть стол в исходную позицию (для геометрии и подъёма кия) */
  reset(): Sim { this.sim.restore(this.base); return this.sim; }

  /** Подъём кия, при котором он проходит к точке удара (как на экране игры) */
  elevFor(striker: number, angle: number, a: number, b: number): number {
    return this.reset().cueElevation(striker, angle, a, b).elevDeg;
  }

  private begin(s: Shot): Sim {
    const sim = this.reset();
    sim.events = [];
    sim.strike(s.striker, s.angle, s.power, s.a, s.b, { elev: s.elev });
    return sim;
  }

  /** Первое касание битком другого шара: кого задел, где стоял задетый и куда пошёл */
  contact(s: Shot, maxT = 5): { hit: number; obj: Vec2; dir: Vec2 } | null {
    const sim = this.begin(s), end = sim.time + maxT;
    while (sim.time < end && sim.isMoving()) {
      sim.advance(DT); this.steps++;
      for (const e of sim.events) {
        if (e.type === 'ball' && (e.i === s.striker || e.j === s.striker)) {
          const o = e.i === s.striker ? e.j : e.i, B = sim.balls[o], sp = Math.hypot(B.v[0], B.v[1]);
          if (sp < 1e-9) return null;
          const at = e.i === s.striker ? e.pj : e.pi;
          return { hit: o, obj: [at[0], at[1]], dir: [B.v[0] / sp, B.v[1] / sp] };
        }
      }
      sim.events.length = 0;
    }
    return null;
  }

  /**
   * Где прошёл шар ball относительно точки target при подходе по направлению u:
   * поперечный сдвиг (+ влево) в момент, когда шар дошёл до target, упал, ударился о борт или остановился.
   * rails — сколько касаний борта разрешено до лузы (дуплет — одно); следим за шаром после последнего.
   */
  approach(s: Shot, ball: number, target: Vec2, u: Vec2, maxT = 8, rails = 0): { lat: number; reached: boolean; pocket: number } {
    const sim = this.begin(s), end = sim.time + maxT, B = sim.balls[ball];
    const lat = (p: Vec2): number => u[0] * (p[1] - target[1]) - u[1] * (p[0] - target[0]);
    const depth = (p: Vec2): number => u[0] * (p[0] - target[0]) + u[1] * (p[1] - target[1]);
    // следим за шаром после соударения: битком (свояк) — после касания шара, прицельным — когда он поехал
    let prev: Vec2 = [B.p[0], B.p[1]], armed = false, hits = 0;
    while (sim.time < end && sim.isMoving()) {
      sim.advance(DT); this.steps++;
      for (const e of sim.events) {
        if (e.type === 'ball' && ball === s.striker && (e.i === ball || e.j === ball)) armed = true;
        if (e.type === 'pocket' && e.i === ball) return { lat: lat(prev), reached: true, pocket: e.pocket };
        if (e.type === 'cushion' && e.i === ball && !e.jaw && e.speed > 0.05 && ++hits > rails) return { lat: lat([B.p[0], B.p[1]]), reached: false, pocket: -1 };
      }
      sim.events.length = 0;
      if (!B.on) return { lat: lat(prev), reached: true, pocket: B.pocket };
      const p: Vec2 = [B.p[0], B.p[1]];
      if (!armed && ball !== s.striker && (p[0] !== prev[0] || p[1] !== prev[1])) armed = true;
      const moved = armed && hits >= rails;
      if (moved && depth(p) >= 0 && depth(prev) < 0) {
        // точка пересечения плоскости цели — по линейной интерполяции внутри шага
        const d0 = depth(prev), d1 = depth(p), f = d1 !== d0 ? -d0 / (d1 - d0) : 1;
        const q: Vec2 = [prev[0] + (p[0] - prev[0]) * f, prev[1] + (p[1] - prev[1]) * f];
        return { lat: lat(q), reached: true, pocket: -1 };
      }
      if (moved && sim.ballState(B) === 0 && B.holeT < 0) return { lat: lat(p), reached: false, pocket: -1 };
      prev = p;
    }
    return { lat: lat(prev), reached: false, pocket: -1 };
  }

  /** Упадёт ли шар ball: номер лузы или −1. rails — сколько касаний борта разрешено до лузы (дуплет — одно) */
  fate(s: Shot, ball: number, maxT = 8, rails = 0): number {
    const sim = this.begin(s), end = sim.time + maxT, B = sim.balls[ball];
    let moved = ball === s.striker, hits = 0;
    while (sim.time < end && sim.isMoving()) {
      sim.advance(DT); this.steps++;
      for (const e of sim.events) {
        if (e.type === 'pocket' && e.i === ball) return e.pocket;
        if (e.type === 'cushion' && e.i === ball && !e.jaw && e.speed > 0.05 && ++hits > rails) return -1;
      }
      sim.events.length = 0;
      if (!B.on) return B.pocket;
      if (!moved && (B.v[0] !== 0 || B.v[1] !== 0)) moved = true;
      if (moved && sim.ballState(B) === 0 && B.holeT < 0) return -1;
    }
    return -1;
  }

  /** Полный прогон до остановки — как на столе: запись для судьи, итог, позиция после удара */
  full(s: Shot, isBreak: boolean, rule: CompletionRule, maxT = 40): Outcome {
    const sim = this.reset();
    sim.events = [];
    const rec = new ShotRecorder(sim, s.striker);
    sim.strike(s.striker, s.angle, s.power, s.a, s.b, { elev: s.elev });
    const end = sim.time + maxT;
    while (sim.isMoving() && sim.time < end) { sim.advance(DT); this.steps++; rec.capture(sim); }
    sim.settle();
    const j = isBreak ? judgeBreak(rec.finish()) : judgeShot(rec.finish(), rule);
    const legal = j.contact && j.completed;
    if (!legal) respot(sim, j.potted);
    return { legal, potted: j.potted, judgement: j, end: sim.snapshot() };
  }
}
