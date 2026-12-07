// Запись удара для судейства: касания шаров и бортов, пересечения центральной линии, падения в лузы.
// Подключается к любому прогону физики: после каждого шага sim.advance() вызывается capture().

import type { RailId, Sim, SimEvent, Vec2 } from '../physics';

export type ShotEvent =
  /** Касание шаров a и b; pa, pb — где стояли их центры */
  | { k: 'contact'; a: number; b: number; pa: Vec2; pb: Vec2; t: number }
  /** Касание борта (или губки этого борта) */
  | { k: 'rail'; ball: number; rail: RailId; jaw: boolean; t: number }
  /** Центр шара перешёл через центральную линию */
  | { k: 'cross'; ball: number; t: number }
  | { k: 'pot'; ball: number; pocket: number; t: number };

export interface ShotRecord {
  /** Каким шаром били */
  striker: number;
  /** У какого борта шар стоял вплотную перед ударом (−1 — не у борта) */
  frozen: Array<RailId | -1>;
  /** Был ли шар на столе перед ударом */
  onBefore: boolean[];
  /** События по порядку времени */
  events: ShotEvent[];
}

/** Шар вплотную к борту: зазор до носика меньше этого, м */
const FROZEN_GAP = 0.0006;

const sideOf = (x: number): -1 | 0 | 1 => (x > 0 ? 1 : x < 0 ? -1 : 0);

export class ShotRecorder {
  private rec: ShotRecord;
  private arr: SimEvent[] | null = null;
  private seen = 0;
  private side: Array<-1 | 0 | 1>;
  private lastX: number[];
  private lastT: number;

  /** Вызывать до удара: запоминает, кто где стоит */
  constructor(sim: Sim, striker: number) {
    const T = sim.T;
    const frozen = sim.balls.map((b): RailId | -1 => {
      if (!b.on) return -1;
      for (let k = 0; k < 6; k++) {
        const s = T.segs[k];
        const rx = b.p[0] - s.a[0], ry = b.p[1] - s.a[1];
        const gap = rx * s.n[0] + ry * s.n[1] - T.Dc, lam = rx * s.d[0] + ry * s.d[1];
        if (Math.abs(gap) < FROZEN_GAP && lam >= 0 && lam <= s.len) return T.segRail[k];
      }
      return -1;
    });
    this.rec = { striker, frozen, onBefore: sim.balls.map(b => b.on), events: [] };
    // Примечание 3 к п. 20: если центр стоял ровно на линии, уход в любую половину пересечением не считается
    this.side = sim.balls.map(b => sideOf(b.p[0]));
    this.lastX = sim.balls.map(b => b.p[0]);
    this.lastT = sim.time;
    this.arr = sim.events;
    this.seen = sim.events.length;
  }

  /** Вызывать после каждого шага физики */
  capture(sim: Sim): void {
    if (sim.events !== this.arr) { this.arr = sim.events; this.seen = 0; }
    const step: ShotEvent[] = [];
    for (let k = this.seen; k < sim.events.length; k++) {
      const e = sim.events[k];
      if (e.type === 'ball') step.push({ k: 'contact', a: e.i, b: e.j, pa: e.pi, pb: e.pj, t: e.time });
      else if (e.type === 'cushion') step.push({ k: 'rail', ball: e.i, rail: e.rail, jaw: e.jaw, t: e.time });
      else if (e.type === 'pocket') step.push({ k: 'pot', ball: e.i, pocket: e.pocket, t: e.time });
    }
    this.seen = sim.events.length;
    const t0 = this.lastT, t1 = sim.time;
    sim.balls.forEach((b, i) => {
      const x0 = this.lastX[i], x1 = b.p[0], s1 = sideOf(x1);
      if (this.side[i] === 0) { if (s1 !== 0) this.side[i] = s1; }
      else if (s1 !== 0 && s1 !== this.side[i]) {
        // время пересечения — по линейной интерполяции внутри шага
        const f = x0 !== x1 ? x0 / (x0 - x1) : 1;
        step.push({ k: 'cross', ball: i, t: t0 + (t1 - t0) * Math.min(1, Math.max(0, f)) });
        this.side[i] = s1;
      }
      this.lastX[i] = x1;
    });
    this.lastT = t1;
    step.sort((p, q) => p.t - q.t);
    for (const e of step) this.rec.events.push(e);
  }

  finish(): ShotRecord { return this.rec; }
}
