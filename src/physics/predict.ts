// Прогон удара без кикса: основа линий прицела и (дальше) бота

import { DT } from './constants';
import type { Vec2 } from './math';
import type { Sim } from './sim';

export interface Prediction {
  /** Путь битка (точки через ~2 мм) */
  cb: Vec2[];
  /** Индекс первого задетого шара, −1 — не задет */
  ob: number;
  /** Путь первого задетого шара от момента удара */
  obPath: Vec2[] | null;
  /** Где был биток в момент соударения */
  contact: Vec2 | null;
  contactIdx: number;
  /** Откуда начинается «хвост» пути битка: соударение или первый борт, если шар не задет */
  markIdx: number;
  cbPocket: number;
  obPocket: number;
  obStart: Vec2 | null;
  /** Где шар остановился, если путь кончился остановкой */
  cbStop: Vec2 | null;
  obStop: Vec2 | null;
}

/**
 * Прогон удара (scratch — запасной Sim с теми же настройками, состояние sim не меняется).
 * Путь битка: до первого касания после удара по шару (или до третьего касания, если шар не задет).
 * Путь первого задетого шара: до его первого касания — борт, другой шар или луза (губки путь не обрывают).
 * tail — сколько метров пути считать после соударения (или после первого борта, если шар не задет).
 */
export function predictShot(sim: Sim, scratch: Sim, i: number, angle: number, power: number, a: number, b: number,
  elevDeg: number, maxT?: number, tail?: number): Prediction {
  scratch.restore(sim.snapshot());
  scratch.strike(i, angle, power, a, b, { elev: elevDeg });
  scratch.events = [];
  const B = scratch.balls, cb = B[i];
  const res: Prediction = { cb: [[cb.p[0], cb.p[1]]], ob: -1, obPath: null, contact: null, contactIdx: -1, markIdx: -1,
    cbPocket: -1, obPocket: -1, obStart: null, cbStop: null, obStop: null };
  let cbHits = 0, afterOb = 0, cbDone = false, obDone = false, tHit = -1;
  const lim = tail || Infinity;
  let cbLen = 0, cbMark = -1, obLen = 0;
  let obPath: Vec2[] = [];
  const push = (path: Vec2[], p: Vec2): number => {
    const l = path[path.length - 1], d = Math.hypot(p[0] - l[0], p[1] - l[1]);
    if (d <= 0.002) return 0;
    path.push([p[0], p[1]]); return d;
  };
  const pushCb = (p: Vec2): void => { cbLen += push(res.cb, p); };
  const pushOb = (p: Vec2): void => { obLen += push(obPath, p); };
  const end = scratch.time + (maxT || 6);
  while (scratch.time < end && scratch.isMoving() && !(cbDone && (res.ob < 0 || obDone))) {
    scratch.advance(DT);
    for (const e of scratch.events) {
      if (e.type === 'ball') {
        const other = e.i === i ? e.j : e.j === i ? e.i : -1;
        if (other >= 0 && !cbDone) {
          pushCb(cb.p);
          if (res.ob < 0) {
            res.ob = other; tHit = scratch.time; res.contact = [cb.p[0], cb.p[1]];
            res.contactIdx = res.markIdx = res.cb.length - 1; cbMark = cbLen;
            res.obStart = [B[other].p[0], B[other].p[1]];
            obPath = [[res.obStart[0], res.obStart[1]]]; res.obPath = obPath;
          } else afterOb++;
          cbHits++;
        }
        if (res.ob >= 0 && !obDone && (e.i === res.ob || e.j === res.ob) && obPath.length > 1) { pushOb(B[res.ob].p); obDone = true; }
      } else if (e.type === 'cushion') {
        // путь не обрывают касание губки (шар может после него упасть или вылететь обратно),
        // скользящее касание борта (шар, прижатый к борту, катится вдоль него)
        // и касание борта в момент соударения шаров (оба шара у борта)
        const bb = B[e.i], real = !e.jaw && e.speed > 0.15 * Math.hypot(bb.v[0], bb.v[1]) && !(tHit >= 0 && scratch.time - tHit < 0.03);
        if (e.i === i && !cbDone) {
          pushCb(cb.p);
          if (real) { cbHits++; if (res.ob >= 0) afterOb++; else if (cbMark < 0) { cbMark = cbLen; res.markIdx = res.cb.length - 1; } }
        }
        if (e.i === res.ob && !obDone) { pushOb(B[res.ob].p); if (real) obDone = true; }
      } else if (e.type === 'pocket') {
        if (e.i === i && !cbDone) { pushCb(cb.p); res.cbPocket = e.pocket; cbDone = true; }
        if (e.i === res.ob && !obDone) { pushOb(B[res.ob].p); res.obPocket = e.pocket; obDone = true; }
      }
    }
    scratch.events = [];
    if (!cbDone && (afterOb >= 1 || (res.ob < 0 && cbHits >= 3))) cbDone = true;
    if (!cbDone && cb.on) pushCb(cb.p);
    if (res.ob >= 0 && !obDone && B[res.ob].on) pushOb(B[res.ob].p);
    if (!cbDone && cbMark >= 0 && cbLen - cbMark > lim) cbDone = true;
    if (res.ob >= 0 && !obDone && obLen > lim) obDone = true;
  }
  res.cbStop = !cbDone && cb.on && scratch.ballState(cb) === 0 ? [cb.p[0], cb.p[1]] : null;
  res.obStop = res.ob >= 0 && !obDone && B[res.ob].on && scratch.ballState(B[res.ob]) === 0 ? [B[res.ob].p[0], B[res.ob].p[1]] : null;
  return res;
}
