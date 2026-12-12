// Геометрия бота: какие удары вообще возможны (без физики) и насколько они трудны.
// Три вида: забить чужой (прицельный) шар; свояк — биток уходит в лузу по касательной после соударения;
// дуплет — прицельный шар от одного борта в лузу. Точную наводку, силу и винт потом подбирает физика.

import type { Ball, Sim, Vec2 } from '../physics';

export type ShotKind = 'object' | 'own' | 'bank';

export interface PocketAim {
  k: number;
  kind: 'corner' | 'side';
  /** Куда вести центр забиваемого шара: за линию провала, внутрь лузы */
  target: Vec2;
  /** Середина створа между губками */
  mouth: Vec2;
  jaws: Array<{ c: Vec2; r: number }>;
}

export interface Candidate {
  kind: ShotKind;
  striker: number;
  object: number;
  pocket: number;
  /** Где центр битка в момент соударения («призрак») */
  ghost: Vec2;
  /** Направление кия на призрака, рад */
  angle: number;
  /** cos угла резки (1 — прямой удар) */
  cosCut: number;
  /** Путь битка до соударения и путь забиваемого шара до створа, м */
  d1: number;
  d2: number;
  /** Куда идёт забиваемый шар к лузе (единичный вектор; у дуплета — после борта) */
  dir: Vec2;
  /** Дуплет: где шар коснётся борта */
  bounce?: Vec2;
  /** Запас по губкам и бортам, м (меньше нуля — заденет) */
  margin: number;
  /** Допуск прицела, рад: в этих пределах шар ещё падает (оценка без физики) */
  tol: number;
  /** Оценка вероятности забить при данном разбросе прицела */
  p: number;
}

/** Самый тонкий срез, который бот рассматривает: 80° */
const COS_MAX_CUT = Math.cos(80 * Math.PI / 180);
/** Сколько своего хода битку нужно после соударения, чтобы уйти в лузу: срез не меньше ~15° */
const MIN_OWN_SIN = 0.26;
/** Шар, задевший губку, ещё может упасть: добавка к допуску, м */
const JAW_BONUS = { corner: 0.004, side: 0.003 };
/** Луза по физике принимает шире, чем чистый проход между губками: медиана окна физики к оценке — 2,75 (scripts/calib-window.ts) */
const TOL_SCALE = 2.5;
/** Биток почти касается прицельного: ближе этого зазора удар «через призрака» не получится, шар пойдёт по линии центров */
const TOUCH_GAP = 0.003;
/** Свояк труднее: винт и сила сильнее влияют на путь битка */
const OWN_FACTOR = 0.85;
/** Дуплет труднее: угол отскока зависит от силы и вращения */
const BANK_FACTOR = 0.4;
/** Не играть дуплет у самой лузы: от борта ближе этого к углу или средней лузе, м */
const BANK_EDGE = 0.1;
/** Тонкая резка труднее, чем следует из одной геометрии: «толщину» касания глаз оценивает хуже */
const CUT_K = 0.25;
/** Поднятый кий: выше этого подъёма бить труднее, градусы; и на сколько градусов подъёма ошибка руки растёт вдвое */
const ELEV_FREE = 5;
const ELEV_DOUBLE = 15;

/**
 * Во сколько раз ошибка руки больше обычной на этом ударе: тонкая резка и поднятый кий.
 * Резка 45° — в 1,1 раза, 70° — в 1,5, 80° — в 2,2; кий под 20° — в 2 раза.
 */
export function difficulty(cosCut: number, elevDeg = 0): number {
  const cut = 1 + CUT_K * (1 / Math.max(cosCut, 0.17) - 1);
  const elev = 1 + Math.max(0, elevDeg - ELEV_FREE) / ELEV_DOUBLE;
  return cut * elev;
}

/** Вероятность забить: допуск tol (рад) против ошибки руки sigma (рад) с поправкой на трудность и вид удара */
export function potChance(tol: number, kind: ShotKind, cosCut: number, sigma: number, elevDeg = 0): number {
  let p = erf(tol / (sigma * difficulty(cosCut, elevDeg) * Math.SQRT2));
  if (kind === 'own') p *= OWN_FACTOR;
  else if (kind === 'bank') p *= BANK_FACTOR;
  return p;
}

export function pocketAims(sim: Sim): PocketAim[] {
  return sim.T.pockets.map((pk, k) => {
    const j0 = pk.jaws[0].C, j1 = pk.jaws[1].C;
    const depth = pk.fall + 0.03;
    return {
      k, kind: pk.kind,
      target: [pk.K[0] + pk.d[0] * depth, pk.K[1] + pk.d[1] * depth],
      mouth: [(j0[0] + j1[0]) / 2, (j0[1] + j1[1]) / 2],
      jaws: pk.jaws.map(j => ({ c: j.C, r: j.r }))
    };
  });
}

/** Функция ошибок (приближение Абрамовица — Стиган, точность 1e-7) */
export function erf(x: number): number {
  const s = x < 0 ? -1 : 1;
  x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}

/** Центр шара может быть здесь: внутри поля (с запасом в пару миллиметров у луз) */
export function insideField(sim: Sim, p: Vec2): boolean {
  const T = sim.T, e = 0.002;
  return Math.abs(p[0]) <= T.L / 2 - T.Dc + e && Math.abs(p[1]) <= T.W / 2 - T.Dc + e;
}

/** Свободен ли путь центра шара от a до b: ни один другой шар не ближе 2R к отрезку */
export function pathClear(sim: Sim, a: Vec2, b: Vec2, skip1: number, skip2: number): boolean {
  const D = 2 * sim.R - 1e-5, D2 = D * D;
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  for (const o of sim.balls) {
    if (!o.on || o.id === skip1 || o.id === skip2) continue;
    let t = L2 > 0 ? ((o.p[0] - a[0]) * dx + (o.p[1] - a[1]) * dy) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = a[0] + t * dx - o.p[0], qy = a[1] + t * dy - o.p[1];
    if (qx * qx + qy * qy < D2) return false;
  }
  return true;
}

/**
 * Запас пути шара от from к лузе: насколько центр проходит дальше, чем нужно, от губок и от носиков бортов.
 * Меньше нуля — шар заденет губку или борт.
 */
export function pocketMargin(sim: Sim, pa: PocketAim, from: Vec2): number {
  const R = sim.R, T = sim.T;
  const tx = pa.target[0] - from[0], ty = pa.target[1] - from[1], len = Math.hypot(tx, ty);
  if (len < 1e-9) return 0;
  const ux = tx / len, uy = ty / len;
  let m = Infinity;
  for (const j of pa.jaws) {
    const rx = j.c[0] - from[0], ry = j.c[1] - from[1];
    let s = rx * ux + ry * uy;
    s = s < 0 ? 0 : s > len ? len : s;
    const d = Math.hypot(from[0] + ux * s - j.c[0], from[1] + uy * s - j.c[1]);
    m = Math.min(m, d - (R + j.r));
  }
  // носики бортов: путь до створа не должен подходить к борту ближе, чем центр шара при касании
  const mx = pa.mouth[0] - from[0], my = pa.mouth[1] - from[1];
  for (let k = 0; k < 6; k++) {
    const sg = T.segs[k];
    const d0 = (from[0] - sg.a[0]) * sg.n[0] + (from[1] - sg.a[1]) * sg.n[1];
    const d1 = d0 + mx * sg.n[0] + my * sg.n[1];
    const l0 = (from[0] - sg.a[0]) * sg.d[0] + (from[1] - sg.a[1]) * sg.d[1];
    const l1 = l0 + mx * sg.d[0] + my * sg.d[1];
    // часть пути, что идёт вдоль этого куска борта
    let t0 = 0, t1 = 1;
    if (Math.abs(l1 - l0) > 1e-12) {
      const ta = (0 - l0) / (l1 - l0), tb = (sg.len - l0) / (l1 - l0);
      t0 = Math.max(0, Math.min(ta, tb)); t1 = Math.min(1, Math.max(ta, tb));
    } else if (l0 < 0 || l0 > sg.len) continue;
    if (t0 > t1) continue;
    const dmin = Math.min(d0 + (d1 - d0) * t0, d0 + (d1 - d0) * t1);
    m = Math.min(m, dmin - T.Dc);
  }
  return m;
}

function score(sim: Sim, kind: ShotKind, margin: number, pa: PocketAim, d1: number, d2: number, cosCut: number, sigma: number): { tol: number; p: number } {
  const room = margin + JAW_BONUS[pa.kind];
  if (room <= 0) return { tol: 0, p: 0 };
  const gain = 1 + d1 / (2 * sim.R * Math.max(cosCut, 0.05));
  const tol = TOL_SCALE * room / Math.max(d2, 0.05) / gain;
  return { tol, p: potChance(tol, kind, cosCut, sigma) };
}

/** Забить прицельный шар o битком c в лузу pa */
export function objectShot(sim: Sim, c: Ball, o: Ball, pa: PocketAim, sigma: number): Candidate | null {
  const R = sim.R;
  const tx = pa.target[0] - o.p[0], ty = pa.target[1] - o.p[1], d2t = Math.hypot(tx, ty);
  if (d2t < 1e-6) return null;
  const ux = tx / d2t, uy = ty / d2t;
  const ghost: Vec2 = [o.p[0] - 2 * R * ux, o.p[1] - 2 * R * uy];
  const gx = ghost[0] - c.p[0], gy = ghost[1] - c.p[1], d1 = Math.hypot(gx, gy);
  // биток вплотную к прицельному: шар уйдёт по линии центров, так что годится, только если она смотрит в лузу
  if (Math.hypot(o.p[0] - c.p[0], o.p[1] - c.p[1]) < 2 * R + TOUCH_GAP && d1 > 0.004) return null;
  const vx = d1 > 1e-9 ? gx / d1 : ux, vy = d1 > 1e-9 ? gy / d1 : uy;
  const cosCut = vx * ux + vy * uy;
  if (cosCut < COS_MAX_CUT) return null;
  if (!insideField(sim, ghost)) return null;
  const margin = pocketMargin(sim, pa, o.p);
  if (margin + JAW_BONUS[pa.kind] <= 0) return null;
  if (!pathClear(sim, c.p, ghost, c.id, o.id)) return null;
  if (!pathClear(sim, o.p, pa.mouth, c.id, o.id)) return null;
  const d2 = Math.hypot(pa.mouth[0] - o.p[0], pa.mouth[1] - o.p[1]);
  const { tol, p } = score(sim, 'object', margin, pa, d1, d2, cosCut, sigma);
  if (p <= 0) return null;
  return { kind: 'object', striker: c.id, object: o.id, pocket: pa.k, ghost, angle: Math.atan2(vy, vx), cosCut, d1, d2, dir: [ux, uy], margin, tol, p };
}

/**
 * Свояк: биток c бьёт по шару o и уходит в лузу pa по касательной (удар без вращения в момент соударения).
 * Призрак лежит там, где касательная смотрит в лузу: угол o — призрак — луза прямой (окружность Фалеса).
 */
export function ownShots(sim: Sim, c: Ball, o: Ball, pa: PocketAim, sigma: number): Candidate[] {
  const R = sim.R, O = o.p, T = pa.target, out: Candidate[] = [];
  const wx = T[0] - O[0], wy = T[1] - O[1], D = Math.hypot(wx, wy);
  if (D <= 2 * R + 1e-6) return out;
  const beta = Math.acos(2 * R / D), hx = wx / D, hy = wy / D;
  for (const sgn of [1, -1]) {
    const ca = Math.cos(sgn * beta), sa = Math.sin(sgn * beta);
    const rx = 2 * R * (hx * ca - hy * sa), ry = 2 * R * (hx * sa + hy * ca);
    const ghost: Vec2 = [O[0] + rx, O[1] + ry];
    const nx = -rx / (2 * R), ny = -ry / (2 * R);
    const tx = T[0] - ghost[0], ty = T[1] - ghost[1], d2t = Math.hypot(tx, ty);
    const ux = tx / d2t, uy = ty / d2t;
    const gx = ghost[0] - c.p[0], gy = ghost[1] - c.p[1], d1 = Math.hypot(gx, gy);
    if (d1 < 1e-6) continue;
    if (Math.hypot(O[0] - c.p[0], O[1] - c.p[1]) < 2 * R + TOUCH_GAP && d1 > 0.004) continue;
    const vx = gx / d1, vy = gy / d1;
    const cosCut = vx * nx + vy * ny, along = vx * ux + vy * uy;
    if (cosCut < COS_MAX_CUT || along < MIN_OWN_SIN) continue;
    if (!insideField(sim, ghost)) continue;
    const margin = pocketMargin(sim, pa, ghost);
    if (margin + JAW_BONUS[pa.kind] <= 0) continue;
    if (!pathClear(sim, c.p, ghost, c.id, o.id)) continue;
    if (!pathClear(sim, ghost, pa.mouth, c.id, o.id)) continue;
    const d2 = Math.hypot(pa.mouth[0] - ghost[0], pa.mouth[1] - ghost[1]);
    const { tol, p } = score(sim, 'own', margin, pa, d1, d2, cosCut, sigma);
    if (p <= 0) continue;
    out.push({ kind: 'own', striker: c.id, object: o.id, pocket: pa.k, ghost, angle: Math.atan2(vy, vx), cosCut, d1, d2, dir: [ux, uy], margin, tol, p });
  }
  return out;
}

/**
 * Дуплет: шар o от одного борта в лузу pa. Отражаем цель в лузе относительно линии,
 * по которой идёт центр шара при касании борта; физика потом поправит угол отскока.
 */
export function bankShots(sim: Sim, c: Ball, o: Ball, pa: PocketAim, sigma: number): Candidate[] {
  const R = sim.R, T = sim.T, X = T.L / 2 - T.Dc, Y = T.W / 2 - T.Dc, out: Candidate[] = [];
  const rails: Array<{ axis: 0 | 1; at: number }> = [{ axis: 1, at: Y }, { axis: 1, at: -Y }, { axis: 0, at: X }, { axis: 0, at: -X }];
  for (const rl of rails) {
    const t = pa.target, m: Vec2 = rl.axis === 1 ? [t[0], 2 * rl.at - t[1]] : [2 * rl.at - t[0], t[1]];
    // где путь к отражённой цели пересекает линию борта
    const a0 = o.p[rl.axis], a1 = m[rl.axis];
    if ((a0 - rl.at) * (a1 - rl.at) >= 0) continue;
    const f = (rl.at - a0) / (a1 - a0);
    const q: Vec2 = [o.p[0] + (m[0] - o.p[0]) * f, o.p[1] + (m[1] - o.p[1]) * f];
    // отскок — от ровного борта, не у лузы
    const along = q[1 - rl.axis];
    if (rl.axis === 1 ? (Math.abs(along) > T.L / 2 - BANK_EDGE || Math.abs(along) < BANK_EDGE) : Math.abs(along) > T.W / 2 - BANK_EDGE) continue;
    const ux0 = q[0] - o.p[0], uy0 = q[1] - o.p[1], l1 = Math.hypot(ux0, uy0);
    if (l1 < 0.05) continue;
    const ux = ux0 / l1, uy = uy0 / l1;
    const ghost: Vec2 = [o.p[0] - 2 * R * ux, o.p[1] - 2 * R * uy];
    const gx = ghost[0] - c.p[0], gy = ghost[1] - c.p[1], d1 = Math.hypot(gx, gy);
    if (Math.hypot(o.p[0] - c.p[0], o.p[1] - c.p[1]) < 2 * R + TOUCH_GAP && d1 > 0.004) continue;
    const vx = d1 > 1e-9 ? gx / d1 : ux, vy = d1 > 1e-9 ? gy / d1 : uy;
    const cosCut = vx * ux + vy * uy;
    if (cosCut < COS_MAX_CUT || !insideField(sim, ghost)) continue;
    const margin = pocketMargin(sim, pa, q);
    if (margin + JAW_BONUS[pa.kind] <= 0) continue;
    if (!pathClear(sim, c.p, ghost, c.id, o.id) || !pathClear(sim, o.p, q, c.id, o.id) || !pathClear(sim, q, pa.mouth, c.id, o.id)) continue;
    const l2 = Math.hypot(pa.mouth[0] - q[0], pa.mouth[1] - q[1]);
    const { tol, p } = score(sim, 'bank', margin, pa, d1, l1 + l2, cosCut, sigma);
    if (p <= 0) continue;
    const dx = t[0] - q[0], dy = t[1] - q[1], dl = Math.hypot(dx, dy);
    out.push({ kind: 'bank', striker: c.id, object: o.id, pocket: pa.k, ghost, angle: Math.atan2(vy, vx), cosCut, d1, d2: l1 + l2, dir: [dx / dl, dy / dl], bounce: q, margin, tol, p });
  }
  return out;
}

/** Все удары позиции, лучшие первыми. sigma — разброс прицела того, кто бьёт, рад; banks — искать и дуплеты */
export function enumerate(sim: Sim, aims: PocketAim[], sigma: number, ownToo = true, banks = false): Candidate[] {
  const out: Candidate[] = [];
  for (const c of sim.balls) {
    if (!c.on) continue;
    for (const o of sim.balls) {
      if (!o.on || o === c) continue;
      for (const pa of aims) {
        const a = objectShot(sim, c, o, pa, sigma);
        if (a) out.push(a);
        if (ownToo) for (const b of ownShots(sim, c, o, pa, sigma)) out.push(b);
        if (banks) for (const b of bankShots(sim, c, o, pa, sigma)) out.push(b);
      }
    }
  }
  out.sort((x, y) => y.p - x.p);
  return out;
}

/**
 * Насколько хороша позиция для того, кто бьёт: вероятность забить лучший удар
 * плюс немного за запасной вариант (если лучший перекрыт или не выйдет).
 */
export function positionValue(sim: Sim, aims: PocketAim[], sigma: number): number {
  let p1 = 0, p2 = 0;
  for (const c of enumerate(sim, aims, sigma)) {
    if (c.p > p1) { p2 = p1; p1 = c.p; } else if (c.p > p2) p2 = c.p;
    if (p1 >= 0.999 && p2 >= 0.9) break;
  }
  return 1 - (1 - p1) * (1 - 0.3 * p2);
}
