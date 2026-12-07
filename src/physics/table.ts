// Геометрия стола: носики бортов, губки луз, провалы.
// Начало координат — центр стола; x — вдоль стола (к заднему борту, где ставится пирамида), y — поперёк.
// Края игрового поля — линии носиков резины.

import { FACE_LEN } from './constants';
import { clamp, type Vec2 } from './math';
import type { PhysicsParams } from './params';

/** Отрезок борта или грани губки; n — нормаль внутрь поля, d — направление отрезка */
export interface Seg { a: Vec2; b: Vec2; n: Vec2; d: Vec2; len: number }
/** Закругление губки */
export interface Arc { c: Vec2; r: number }
/** Губка: C — центр закругления, A — где кончается носик борта, B–E — грань в лузу */
export interface Jaw { C: Vec2; A: Vec2; B: Vec2; E: Vec2; f: Vec2; nf: Vec2; nRail: Vec2; r: number }
interface JawLocal extends Jaw { dC: number }
/**
 * Борт стола: 0 — длинный при y = +W/2, 1 — длинный при y = −W/2,
 * 2 — задний короткий (x = +L/2, у пирамиды), 3 — передний короткий (x = −L/2, у дома).
 * Длинный борт со средней лузой — один борт; губка относится к своему борту.
 */
export type RailId = 0 | 1 | 2 | 3;
/**
 * Луза: K — угол стола (или середина борта), d — направление в лузу, q — поперёк;
 * fall — где начинается провал вдоль d, half — полуширина провала; jawRails — к каким бортам относятся губки.
 */
export interface Pocket {
  kind: 'corner' | 'side'; K: Vec2; d: Vec2; q: Vec2; fall: number; half: number; jaws: [Jaw, Jaw]; jawRails: [RailId, RailId];
}
/** Кусок резины между лузами (для отрисовки) */
export interface Piece { j1: Jaw; j2: Jaw; n: Vec2 }

export interface Table {
  L: number; W: number; R: number;
  /** Расстояние от центра шара до линии носика в момент касания */
  Dc: number;
  /** Угол касания резины выше центра шара (модель Han) */
  sinT: number; cosT: number;
  segs: Seg[]; arcs: Arc[]; pockets: Pocket[]; pieces: Piece[];
  /** К какому борту относится каждый отрезок и каждое закругление губки */
  segRail: RailId[]; arcRail: RailId[];
  cushionDepth: number; railWidth: number;
}

function makeSeg(a: Vec2, b: Vec2, n: Vec2): Seg {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  return { a, b, n, d: [dx / len, dy / len], len };
}

// Губка угловой лузы в локальных координатах лузы (1,1): начало — угол стола, верхний борт — ось x.
function cornerJawLocal(P: PhysicsParams): JawLocal {
  const s = P.cornerMouth / 2, r = P.cornerJawRadius, al = P.cornerJawAngle * Math.PI / 180;
  const d: Vec2 = [Math.SQRT1_2, Math.SQRT1_2];
  const e: Vec2 = [-Math.SQRT1_2, Math.SQRT1_2];
  const C: Vec2 = [-Math.SQRT2 * (s + r) + r, r];
  const A: Vec2 = [C[0], 0];
  const f: Vec2 = [Math.cos(al) * d[0] + Math.sin(al) * e[0], Math.cos(al) * d[1] + Math.sin(al) * e[1]];
  const nf: Vec2 = [-Math.cos(al) * e[0] + Math.sin(al) * d[0], -Math.cos(al) * e[1] + Math.sin(al) * d[1]];
  const B: Vec2 = [C[0] + r * nf[0], C[1] + r * nf[1]];
  const E: Vec2 = [B[0] + f[0] * FACE_LEN, B[1] + f[1] * FACE_LEN];
  return { C, A, B, E, f, nf, nRail: [0, -1], r, dC: C[0] * d[0] + C[1] * d[1] };
}

// Правая губка верхней средней лузы, начало — середина верхнего борта.
function sideJawLocal(P: PhysicsParams): JawLocal {
  const s = P.sideMouth / 2, r = P.sideJawRadius, al = P.sideJawAngle * Math.PI / 180;
  const C: Vec2 = [s + r, r];
  const A: Vec2 = [C[0], 0];
  const f: Vec2 = [Math.sin(al), Math.cos(al)];
  const nf: Vec2 = [-Math.cos(al), Math.sin(al)];
  const B: Vec2 = [C[0] + r * nf[0], C[1] + r * nf[1]];
  const E: Vec2 = [B[0] + f[0] * FACE_LEN, B[1] + f[1] * FACE_LEN];
  return { C, A, B, E, f, nf, nRail: [0, -1], r, dC: r };
}

function placeJaw(j: Jaw, K: Vec2, tf: (v: Vec2) => Vec2): Jaw {
  const pt = (p: Vec2): Vec2 => { const q = tf(p); return [K[0] + q[0], K[1] + q[1]]; };
  return { C: pt(j.C), A: pt(j.A), B: pt(j.B), E: pt(j.E), f: tf(j.f), nf: tf(j.nf), nRail: tf(j.nRail), r: j.r };
}

export function buildTable(P: PhysicsParams): Table {
  const L = P.tableLength, W = P.tableWidth;
  const R = P.ballDiameter / 2;
  const h = P.cushionHeight * P.ballDiameter;
  const sinT = clamp((h - R) / R, 0, 0.8);
  const cosT = Math.sqrt(1 - sinT * sinT);
  const Dc = R * cosT;
  const segs: Seg[] = [], arcs: Arc[] = [], pockets: Pocket[] = [];

  const cj = cornerJawLocal(P);
  const corner: Record<string, { long: Jaw; short: Jaw }> = {};
  for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    const K: Vec2 = [sx * L / 2, sy * W / 2];
    const tfLong = (v: Vec2): Vec2 => [sx * v[0], sy * v[1]];
    const tfShort = (v: Vec2): Vec2 => [sx * v[1], sy * v[0]];
    const jl = placeJaw(cj, K, tfLong);
    const js = placeJaw(cj, K, tfShort);
    corner[sx + ',' + sy] = { long: jl, short: js };
    const d: Vec2 = [sx * Math.SQRT1_2, sy * Math.SQRT1_2];
    pockets.push({ kind: 'corner', K, d, q: [-d[1], d[0]], fall: cj.dC + P.cornerShelf,
      half: P.cornerMouth / 2 + 0.06, jaws: [jl, js], jawRails: [sy === 1 ? 0 : 1, sx === 1 ? 2 : 3] });
  }
  const sj = sideJawLocal(P);
  const side: Record<string, { right: Jaw; left: Jaw }> = {};
  for (const sy of [1, -1] as const) {
    const K: Vec2 = [0, sy * W / 2];
    const jr = placeJaw(sj, K, (v) => [v[0], sy * v[1]]);
    const jlf = placeJaw(sj, K, (v) => [-v[0], sy * v[1]]);
    side[String(sy)] = { right: jr, left: jlf };
    const rail: RailId = sy === 1 ? 0 : 1;
    pockets.push({ kind: 'side', K, d: [0, sy], q: [1, 0], fall: sj.dC + P.sideShelf,
      half: P.sideMouth / 2 + 0.06, jaws: [jlf, jr], jawRails: [rail, rail] });
  }

  // Носики бортов: первые 6 отрезков — борта, дальше — грани губок
  for (const sy of [1, -1] as const) {
    segs.push(makeSeg(corner['-1,' + sy].long.A, side[String(sy)].left.A, [0, -sy]));
    segs.push(makeSeg(side[String(sy)].right.A, corner['1,' + sy].long.A, [0, -sy]));
  }
  for (const sx of [1, -1] as const) {
    segs.push(makeSeg(corner[sx + ',-1'].short.A, corner[sx + ',1'].short.A, [-sx, 0]));
  }
  const segRail: RailId[] = [0, 0, 1, 1, 2, 3], arcRail: RailId[] = [];
  // Губки: закругление + грань
  for (const pk of pockets) {
    pk.jaws.forEach((j, k) => {
      arcs.push({ c: j.C, r: j.r });
      segs.push(makeSeg(j.B, j.E, j.nf));
      arcRail.push(pk.jawRails[k]); segRail.push(pk.jawRails[k]);
    });
  }
  // Куски резины между лузами (для отрисовки)
  const pieces: Piece[] = [];
  for (const sy of [1, -1] as const) {
    pieces.push({ j1: corner['-1,' + sy].long, j2: side[String(sy)].left, n: [0, -sy] });
    pieces.push({ j1: side[String(sy)].right, j2: corner['1,' + sy].long, n: [0, -sy] });
  }
  for (const sx of [1, -1] as const) pieces.push({ j1: corner[sx + ',-1'].short, j2: corner[sx + ',1'].short, n: [-sx, 0] });
  return { L, W, R, Dc, sinT, cosT, segs, arcs, pockets, pieces, segRail, arcRail, cushionDepth: 0.05, railWidth: 0.11 };
}

/** Число отрезков-бортов в начале списка segs (остальные — грани губок) */
export const RAIL_SEGS = 6;
