// Симуляция стола: движение шаров, столкновения, лузы, удар кием, геометрия кия над столом.
//
// Модель:
//  - сукно: скольжение (трение растёт с проскальзыванием), качение, затухание вращения вокруг вертикали;
//  - удар кием: импульс вдоль кия, снос битка от винта, подъём кия (массе) и реакция стола при ударе сверху;
//  - кий — конус над столом: где он упирается в борт или шары позади, та часть шара недоступна (удар «с горы»);
//  - шар–шар: упругий удар + трение между шарами по кривой Алциатора (отбросы от резки и винта);
//  - борт и губки: модель Han (2005) — резина касается шара выше центра, учитываются вращение и трение;
//  - лузы: створ между закруглёнными губками; провал за створом, поэтому шар вдоль борта не падает.
// Шаг фиксированный, внутри шага касания ищутся точно по времени, поэтому повтор удара даёт тот же результат.

import { CUE, DEG, DT, G, MAX_EVENTS, SLIP_EPS, V_EPS } from './constants';
import { quatIntegrate, unit, type Quat, type Vec2, type Vec3 } from './math';
import { defaultParams, type PhysicsParams } from './params';
import { buildTable, RAIL_SEGS, type Table } from './table';
import type {
  Ball, Blocker, Clearance, ContactEvent, ElevationResult, ReachZone, SimEvent, Snapshot, StrikeOptions, StrikeResult
} from './types';

export class Sim {
  balls: Ball[] = [];
  time = 0;
  events: SimEvent[] = [];
  P!: PhysicsParams;
  T!: Table;
  /** Радиус шара, м */
  R!: number;
  /** Масса шара, кг */
  m!: number;
  /** Момент инерции шара */
  I!: number;

  constructor(params?: Partial<PhysicsParams>) {
    this.setParams(params);
  }

  setParams(params?: Partial<PhysicsParams>): void {
    this.P = Object.assign(defaultParams(), params || {});
    this.T = buildTable(this.P);
    this.R = this.P.ballDiameter / 2;
    this.m = this.P.ballMass;
    this.I = 0.4 * this.m * this.R * this.R;
  }

  addBall(num: number, x: number, y: number, q?: Quat): Ball {
    const b: Ball = { id: this.balls.length, num, p: [x, y], v: [0, 0], w: [0, 0, 0],
      q: q ? (q.slice() as Quat) : [1, 0, 0, 0], on: true, pocket: -1, potTime: 0, potV: [0, 0], holeT: -1 };
    this.balls.push(b);
    return b;
  }

  clear(): void { this.balls = []; this.time = 0; this.events = []; }

  snapshot(): Snapshot {
    return { time: this.time, balls: this.balls.map(b => ({ id: b.id, num: b.num, p: b.p.slice() as Vec2, v: b.v.slice() as Vec2,
      w: b.w.slice() as Vec3, q: b.q.slice() as Quat, on: b.on, pocket: b.pocket, potTime: b.potTime, potV: b.potV.slice() as Vec2, holeT: b.holeT })) };
  }

  restore(s: Snapshot): void {
    this.time = s.time;
    this.balls = s.balls.map(b => ({ id: b.id, num: b.num, p: b.p.slice() as Vec2, v: b.v.slice() as Vec2, w: b.w.slice() as Vec3,
      q: b.q.slice() as Quat, on: b.on, pocket: b.pocket, potTime: b.potTime, potV: b.potV.slice() as Vec2, holeT: b.holeT === undefined ? -1 : b.holeT }));
    this.events = [];
  }

  /** Скорость шара после удара: сила 0..1 задаёт именно скорость шара, поэтому винт не «съедает» силу */
  ballSpeedFor(power: number): number { return 0.08 + (this.P.maxBallSpeed - 0.08) * power * power; }

  /**
   * Удар кием. angle — направление кия; power 0..1; a — смещение вбок (+ вправо), b — по высоте (+ накат), доли радиуса.
   * Подъём кия наклоняет ось бокового вращения: шар чуть закручивает обратно к линии прицела (компенсирует снос).
   * Удар сверху вжимает шар в сукно: трение о стол в момент удара гасит оттяжку и добавляет накат.
   */
  strike(i: number, angle: number, power: number, a: number, b: number, opts: StrikeOptions = {}): StrikeResult {
    const P = this.P, ball = this.balls[i], R = this.R;
    const elev = (opts.elev !== undefined ? opts.elev : P.cueElev) * DEG;
    let v0 = this.ballSpeedFor(power);
    // вращение растёт с силой, на сильном ударе всё медленнее, но никогда не убывает (раньше убывало — оттяжка на силе пропадала)
    let eff = P.spinEff / Math.sqrt(1 + Math.pow(v0 / P.spinFade, 2));
    let dev = 0;
    if (opts.miscue) { v0 *= opts.miscue.speed; eff *= opts.miscue.spin; dev = opts.miscue.dev * DEG; }
    const ux = Math.cos(angle), uy = Math.sin(angle);
    const squirt = P.squirt * DEG * (a / 0.5);
    const ang = angle + squirt + dev;
    const v: Vec2 = [v0 * Math.cos(ang), v0 * Math.sin(ang)];
    const ce = Math.cos(elev), se = Math.sin(elev);
    const k = 2.5 * eff * v0 / (R * ce);
    const w: Vec3 = [k * (a * ux * se - b * uy), k * (a * uy * se + b * ux), k * a * ce];
    // реакция стола: нормальный импульс m·v0·tgθ, трение не больше μ·N и не больше, чем нужно до качения
    let tableLoss = 0;
    if (se > 1e-4) {
      const sx = v[0] - R * w[1], sy = v[1] + R * w[0], us = Math.hypot(sx, sy);
      if (us > 1e-9) {
        const N = v0 * se / ce;
        const F = Math.min((P.muSlide + P.muSlideK * us) * N, us / 3.5);
        const ex = sx / us, ey = sy / us;
        v[0] -= F * ex; v[1] -= F * ey;
        w[0] -= 2.5 * F / R * ey; w[1] += 2.5 * F / R * ex;
        tableLoss = F;
      }
    }
    ball.v = v; ball.w = w;
    this.events.push({ type: 'cue', i, speed: v0, miscue: !!opts.miscue });
    return { ballSpeed: Math.hypot(v[0], v[1]), topspin: b, side: a, squirtDeg: squirt / DEG, elevDeg: elev / DEG,
      miscue: !!opts.miscue, spinEff: eff, tableLoss };
  }

  /**
   * Пройдёт ли кий: наклейка в точке (a, b) — доли R в плоскости, перпендикулярной кию, подъём elev (рад).
   * Кий — конус от наклейки к турняку. Препятствия — шары и борта (носик резины и край деревянного борта).
   * Возвращает запас в метрах (меньше нуля — кий упирается) и что мешает.
   */
  cueClearance(i: number, angle: number, a: number, b: number, elev: number): Clearance {
    const R = this.R, cb = this.balls[i], T = this.T;
    const ux = Math.cos(angle), uy = Math.sin(angle), ce = Math.cos(elev), se = Math.sin(elev);
    const dx = ce * ux, dy = ce * uy, dz = -se;
    const nx = se * ux, ny = se * uy, nz = ce;
    const k = Math.sqrt(Math.max(0, 1 - a * a - b * b));
    const px = cb.p[0] + R * (a * uy + b * nx - k * dx);
    const py = cb.p[1] + R * (-a * ux + b * ny - k * dy);
    const pz = R + R * (b * nz - k * dz);
    let margin = Infinity, who: Blocker = null;
    for (const o of this.balls) {
      if (!o.on || o === cb) continue;
      const qx = o.p[0] - px, qy = o.p[1] - py, qz = R - pz;
      let s = -(qx * dx + qy * dy + qz * dz);
      if (s > CUE.len + R) continue;
      s = Math.max(0, Math.min(CUE.len, s));
      const m = Math.hypot(qx + s * dx, qy + s * dy, qz + s * dz) - R - (CUE.r0 + CUE.taper * s);
      if (m < margin) { margin = m; who = o.num; }
    }
    const hN = this.P.cushionHeight * this.P.ballDiameter, hC = hN + 0.004, cd = T.cushionDepth;
    const rails: Array<[number, number, number]> = [[1, 0, T.L / 2], [-1, 0, T.L / 2], [0, 1, T.W / 2], [0, -1, T.W / 2]];
    for (const [rx, ry, H] of rails) {
      const un = ux * rx + uy * ry;
      if (un > -1e-6) continue;
      const al = -ce * un, o0 = px * rx + py * ry - H;
      // в проекции на плоскость поперёк борта ось кия — прямая (o0 + s·al, pz + s·se); кромки — точки
      const edges: Array<[number, number]> = [[0, hN], [cd, hC]];
      for (const [oe, he] of edges) {
        const sAt = (oe - o0) / al;
        let m: number;
        if (sAt < 0) m = pz - CUE.r0 * ce - (hN + (hC - hN) * Math.min(1, o0 / cd));
        else if (sAt > CUE.len) continue;
        else {
          let s = ((oe - o0) * al + (he - pz) * se) / (al * al + se * se);
          s = Math.max(0, Math.min(CUE.len, s));
          m = Math.hypot(o0 + s * al - oe, pz + s * se - he) - (CUE.r0 + CUE.taper * s);
          const zAt = pz + sAt * se;
          if (zAt < he) m = Math.min(m, zAt - he);
        }
        if (m < margin) { margin = m; who = 'rail'; }
      }
    }
    return { margin: margin - CUE.gap, who };
  }

  /** Наименьший подъём кия (градусы), при котором он проходит к точке удара (a, b) */
  cueElevation(i: number, angle: number, a: number, b: number): ElevationResult {
    const th0 = this.P.cueElev * DEG;
    let r = this.cueClearance(i, angle, a, b, th0);
    if (r.margin >= 0) return { elevDeg: this.P.cueElev, blocker: null, ok: true };
    let lo = th0, hi = -1, blocker = r.who;
    for (let t = th0 + 2 * DEG; t <= 80 * DEG + 1e-9; t += 2 * DEG) {
      r = this.cueClearance(i, angle, a, b, t);
      if (r.margin >= 0) { hi = t; break; }
      lo = t; blocker = r.who;
    }
    if (hi < 0) return { elevDeg: 80, blocker, ok: false };
    for (let it = 0; it < 7; it++) {
      const m = (lo + hi) / 2, rr = this.cueClearance(i, angle, a, b, m);
      if (rr.margin >= 0) hi = m; else { lo = m; blocker = rr.who; }
    }
    return { elevDeg: hi / DEG, blocker, ok: true };
  }

  /**
   * Какая часть шара доступна для удара. Обычный удар — с подъёмом не выше cueElevMax.
   * Если даже верх шара так не достать, бьём «с горы»: только верхняя половина, подъём под верх шара.
   * Возвращает нижнюю границу b для столбцов по a.
   */
  reachZone(i: number, angle: number, maxOff: number): ReachZone {
    const N = 24, P = this.P;
    const ok = (a: number, b: number, t: number): boolean => this.cueClearance(i, angle, a, b, t).margin >= 0;
    let th = P.cueElevMax * DEG, steep = false, blocker: Blocker = null;
    if (!ok(0, maxOff, th)) {
      const e = this.cueElevation(i, angle, 0, maxOff);
      th = Math.min(80, e.elevDeg + 6) * DEG; steep = true; blocker = e.blocker;
    }
    const bmin: number[] = [];
    let limited = steep;
    for (let k = 0; k <= N; k++) {
      const a = -maxOff + 2 * maxOff * k / N, bm = Math.sqrt(Math.max(0, maxOff * maxOff - a * a));
      let lo = steep ? 0 : -bm;
      if (!ok(a, bm, th)) { bmin.push(Infinity); limited = true; continue; }
      if (ok(a, lo, th)) { bmin.push(lo); continue; }
      limited = true;
      let hi = bm;
      for (let it = 0; it < 9; it++) { const m = (lo + hi) / 2; if (ok(a, m, th)) hi = m; else lo = m; }
      bmin.push(hi);
    }
    if (limited && blocker === null) {
      // что мешает: смотрим самую нижнюю недоступную точку по центру
      blocker = this.cueClearance(i, angle, 0, -maxOff, th).who;
    }
    return { a0: -maxOff, da: 2 * maxOff / N, bmin, steep, limited, blocker, elevDeg: th / DEG };
  }

  /** Состояние шара: 0 — стоит, 1 — скользит, 2 — катится */
  ballState(b: Ball): 0 | 1 | 2 {
    if (!b.on) return 0;
    const R = this.R;
    const ux = b.v[0] - R * b.w[1], uy = b.v[1] + R * b.w[0];
    if (Math.hypot(ux, uy) > SLIP_EPS) return 1;
    if (Math.hypot(b.v[0], b.v[1]) > V_EPS) return 2;
    return 0;
  }

  isMoving(): boolean {
    for (const b of this.balls) if (b.on && (this.ballState(b) !== 0 || b.holeT >= 0)) return true;
    return false;
  }

  settle(): void {
    for (const b of this.balls) { b.v[0] = b.v[1] = 0; b.w[0] = b.w[1] = b.w[2] = 0; }
  }

  integrateBall(b: Ball, dt: number): void {
    const P = this.P, R = this.R;
    const ms = P.muSlide * G, mr = P.muRoll * G;
    let t = dt, guard = 0;
    while (t > 1e-12 && guard++ < 4) {
      const ux = b.v[0] - R * b.w[1], uy = b.v[1] + R * b.w[0];
      const us = Math.hypot(ux, uy);
      if (us > SLIP_EPS) {
        // трение скольжения μ = μ0 + μ1·u: при сильном проскальзывании сукно «съедает» вращение быстрее
        const ex = ux / us, ey = uy / us;
        const A = 3.5 * G * P.muSlideK, Bc = 3.5 * ms;
        let ts: number, tau: number, D: number, intD: number;
        if (A > 1e-9) {
          const c = Bc / A;
          ts = Math.log(1 + us / c) / A;
          tau = Math.min(t, ts);
          const e = Math.exp(-A * tau);
          const u1 = tau >= ts ? 0 : (us + c) * e - c;
          D = (2 / 7) * (us - u1);
          intD = (2 / 7) * (us * tau - ((us + c) * (1 - e) / A - c * tau));
        } else {
          ts = us / Bc;
          tau = Math.min(t, ts);
          D = ms * tau;
          intD = 0.5 * ms * tau * tau;
        }
        b.p[0] += b.v[0] * tau - ex * intD;
        b.p[1] += b.v[1] * tau - ey * intD;
        b.v[0] -= ex * D; b.v[1] -= ey * D;
        const k = 2.5 * D / R;
        b.w[0] -= k * ey; b.w[1] += k * ex;
        if (tau >= ts) { b.w[0] = -b.v[1] / R; b.w[1] = b.v[0] / R; }
        t -= tau;
      } else {
        const sp = Math.hypot(b.v[0], b.v[1]);
        if (sp > V_EPS) {
          const ex = b.v[0] / sp, ey = b.v[1] / sp;
          const tr = sp / mr;
          const tau = Math.min(t, tr);
          b.p[0] += b.v[0] * tau - 0.5 * mr * ex * tau * tau;
          b.p[1] += b.v[1] * tau - 0.5 * mr * ey * tau * tau;
          const ns = tau >= tr ? 0 : sp - mr * tau;
          b.v[0] = ex * ns; b.v[1] = ey * ns;
          b.w[0] = -b.v[1] / R; b.w[1] = b.v[0] / R;
          t -= tau;
        } else {
          b.v[0] = b.v[1] = 0; b.w[0] = b.w[1] = 0;
          t = 0;
        }
      }
    }
    const az = 2.5 * P.muSpin * G / R * dt;
    if (Math.abs(b.w[2]) <= az) b.w[2] = 0; else b.w[2] -= Math.sign(b.w[2]) * az;
  }

  /** Ближайшее касание за время h (или null) */
  nextEvent(h: number): ContactEvent | null {
    const B = this.balls, R = this.R, Dc = this.T.Dc, segs = this.T.segs, arcs = this.T.arcs;
    let best = h;
    let ev: ContactEvent | null = null;
    const n = B.length;
    for (let i = 0; i < n; i++) {
      const a = B[i];
      if (!a.on) continue;
      const aMov = a.v[0] !== 0 || a.v[1] !== 0;
      for (let j = i + 1; j < n; j++) {
        const b = B[j];
        if (!b.on) continue;
        if (!aMov && b.v[0] === 0 && b.v[1] === 0) continue;
        const dx = b.p[0] - a.p[0], dy = b.p[1] - a.p[1];
        const wx = b.v[0] - a.v[0], wy = b.v[1] - a.v[1];
        const dw = dx * wx + dy * wy;
        if (dw >= 0) continue;
        const dd = dx * dx + dy * dy - 4 * R * R;
        let t: number;
        if (dd <= 0) t = 0;
        else {
          const ww = wx * wx + wy * wy;
          const disc = dw * dw - ww * dd;
          if (disc < 0) continue;
          t = (-dw - Math.sqrt(disc)) / ww;
        }
        if (t < best) { best = t; ev = { type: 'bb', i, j, t: 0 }; }
      }
      if (!aMov) continue;
      for (let k = 0; k < segs.length; k++) {
        const s = segs[k];
        const vn = a.v[0] * s.n[0] + a.v[1] * s.n[1];
        if (vn > -1e-7) continue;
        const dist = (a.p[0] - s.a[0]) * s.n[0] + (a.p[1] - s.a[1]) * s.n[1] - Dc;
        if (dist < -Dc) continue;
        const t = dist <= 0 ? 0 : dist / -vn;
        if (t >= best) continue;
        const cx = a.p[0] + a.v[0] * t - s.a[0], cy = a.p[1] + a.v[1] * t - s.a[1];
        const lam = cx * s.d[0] + cy * s.d[1];
        if (lam < 0 || lam > s.len) continue;
        best = t; ev = { type: 'seg', i, k, t: 0 };
      }
      for (let k = 0; k < arcs.length; k++) {
        const c = arcs[k];
        const rr = c.r + Dc;
        const dx = a.p[0] - c.c[0], dy = a.p[1] - c.c[1];
        const dv = dx * a.v[0] + dy * a.v[1];
        if (dv >= 0) continue;
        const dd = dx * dx + dy * dy - rr * rr;
        let t: number;
        if (dd <= 0) t = 0;
        else {
          const vv = a.v[0] * a.v[0] + a.v[1] * a.v[1];
          const disc = dv * dv - vv * dd;
          if (disc < 0) continue;
          t = (-dv - Math.sqrt(disc)) / vv;
        }
        if (t < best) { best = t; ev = { type: 'arc', i, k, t: 0 }; }
      }
    }
    if (ev) ev.t = best;
    return ev;
  }

  collideBalls(A: Ball, B: Ball): number {
    const R = this.R, m = this.m, I = this.I;
    let nx = B.p[0] - A.p[0], ny = B.p[1] - A.p[1];
    const dist = Math.hypot(nx, ny) || 1e-12;
    nx /= dist; ny /= dist;
    const vn = (A.v[0] - B.v[0]) * nx + (A.v[1] - B.v[1]) * ny;
    if (vn <= 0) return 0;
    const uAx = A.v[0] - R * A.w[2] * ny, uAy = A.v[1] + R * A.w[2] * nx, uAz = R * (A.w[0] * ny - A.w[1] * nx);
    const uBx = B.v[0] + R * B.w[2] * ny, uBy = B.v[1] - R * B.w[2] * nx, uBz = -R * (B.w[0] * ny - B.w[1] * nx);
    const rx = uAx - uBx, ry = uAy - uBy, rz = uAz - uBz;
    const Jn = (1 + this.P.eBall) * 0.5 * m * vn;
    const tx = rx - vn * nx, ty = ry - vn * ny, tz = rz;
    const ts = Math.hypot(tx, ty, tz);
    let Jx = 0, Jy = 0, Jz = 0;
    if (ts > 1e-9) {
      const mu = this.P.ballGrip + this.P.ballFriction * 0.108 * Math.exp(-1.088 * ts);
      const Jt = Math.min(mu * Jn, m * ts / 7);
      Jx = -Jt * tx / ts; Jy = -Jt * ty / ts; Jz = -Jt * tz / ts;
    }
    const Fx = -Jn * nx + Jx, Fy = -Jn * ny + Jy;
    A.v[0] += Fx / m; A.v[1] += Fy / m;
    B.v[0] -= Fx / m; B.v[1] -= Fy / m;
    const k = R / I;
    const dwx = k * ny * Jz, dwy = -k * nx * Jz, dwz = k * (nx * Jy - ny * Jx);
    A.w[0] += dwx; A.w[1] += dwy; A.w[2] += dwz;
    B.w[0] += dwx; B.w[1] += dwy; B.w[2] += dwz;
    return vn;
  }

  /** n — единичная нормаль от точки касания к центру шара (в плоскости стола) */
  collideCushion(b: Ball, nx: number, ny: number, jaw: boolean): number {
    const P = this.P, R = this.R, m = this.m, I = this.I;
    const mu = jaw ? P.muJaw : P.muCushion;
    const sT = this.T.sinT, cT = this.T.cosT;
    const exx = -nx, exy = -ny, eyx = -exy, eyy = exx;
    const vx = b.v[0] * exx + b.v[1] * exy;
    if (vx <= 0) return 0;
    const vy = b.v[0] * eyx + b.v[1] * eyy;
    const wx = b.w[0] * exx + b.w[1] * exy;
    const wy = b.w[0] * eyx + b.w[1] * eyy;
    const wz = b.w[2];
    const s1 = vx * sT + R * wy;
    const s2 = vy + R * (wz * cT - wx * sT);
    const Pn = (1 + P.eCushion) * m * vx * cT;
    const sm = Math.hypot(s1, s2);
    let P1 = 0, P2 = 0;
    if (sm > 1e-12) {
      if ((2 / 7) * m * sm <= mu * Pn) { P1 = -(2 / 7) * m * s1; P2 = -(2 / 7) * m * s2; }
      else { P1 = -mu * Pn * s1 / sm; P2 = -mu * Pn * s2 / sm; }
    }
    const Px = -Pn * cT + P1 * sT, Py = P2, Pz = -Pn * sT - P1 * cT;
    const nvx = vx + Px / m, nvy = vy + Py / m;
    const k = R / I;
    const nwx = wx - k * sT * Py;
    const nwy = wy + k * (sT * Px - cT * Pz);
    const nwz = wz + k * cT * Py;
    b.v[0] = nvx * exx + nvy * eyx; b.v[1] = nvx * exy + nvy * eyy;
    b.w[0] = nwx * exx + nwy * eyx; b.w[1] = nwx * exy + nwy * eyy; b.w[2] = nwz;
    return vx;
  }

  resolve(ev: ContactEvent): void {
    const B = this.balls;
    if (ev.type === 'bb') {
      const A = B[ev.i], Bj = B[ev.j];
      const pi: Vec2 = [A.p[0], A.p[1]], pj: Vec2 = [Bj.p[0], Bj.p[1]];
      const s = this.collideBalls(A, Bj);
      if (s > 0) this.events.push({ type: 'ball', i: ev.i, j: ev.j, speed: s, time: this.time, pi, pj });
    } else if (ev.type === 'seg') {
      const s = this.T.segs[ev.k];
      const jaw = ev.k >= RAIL_SEGS;
      const sp = this.collideCushion(B[ev.i], s.n[0], s.n[1], jaw);
      if (sp > 0) this.events.push({ type: 'cushion', i: ev.i, speed: sp, time: this.time, jaw, rail: this.T.segRail[ev.k] });
    } else {
      const c = this.T.arcs[ev.k], b = B[ev.i];
      const n = unit(b.p[0] - c.c[0], b.p[1] - c.c[1]);
      const sp = this.collideCushion(b, n[0], n[1], true);
      if (sp > 0) this.events.push({ type: 'cushion', i: ev.i, speed: sp, time: this.time, jaw: true, rail: this.T.arcRail[ev.k] });
    }
  }

  /**
   * Шар над провалом падает не мгновенно: нужно время, чтобы он ушёл ниже губок.
   * Медленный шар успевает упасть, быстрый — отскакивает от губки обратно на стол.
   */
  checkPockets(): void {
    const tau = this.P.fallTime;
    for (const b of this.balls) {
      if (!b.on) continue;
      let over = -1, depth = 0;
      for (let k = 0; k < this.T.pockets.length; k++) {
        const pk = this.T.pockets[k];
        const rx = b.p[0] - pk.K[0], ry = b.p[1] - pk.K[1];
        const dd = rx * pk.d[0] + ry * pk.d[1] - pk.fall;
        if (dd > 0 && Math.abs(rx * pk.q[0] + ry * pk.q[1]) < pk.half) { over = k; depth = dd; break; }
      }
      if (over >= 0) {
        if (b.holeT < 0) b.holeT = this.time;
        if (depth > 0.6 * this.R || this.time - b.holeT >= tau) this.pot(b, over);
      } else b.holeT = -1;
      if (b.on && (Math.abs(b.p[0]) > this.T.L / 2 + 0.15 || Math.abs(b.p[1]) > this.T.W / 2 + 0.15)) {
        let best = 0, bd = Infinity;
        this.T.pockets.forEach((pk, k) => { const d = Math.hypot(b.p[0] - pk.K[0], b.p[1] - pk.K[1]); if (d < bd) { bd = d; best = k; } });
        this.pot(b, best);
      }
    }
  }

  pot(b: Ball, k: number): void {
    b.on = false; b.pocket = k; b.potTime = this.time; b.potV = b.v.slice() as Vec2; b.holeT = -1;
    const speed = Math.hypot(b.v[0], b.v[1]);
    b.v[0] = b.v[1] = 0; b.w[0] = b.w[1] = b.w[2] = 0;
    this.events.push({ type: 'pocket', i: b.id, pocket: k, speed, time: this.time });
  }

  advance(h: number): void {
    let t = h, guard = 0;
    while (t > 1e-12) {
      const ev = guard < MAX_EVENTS ? this.nextEvent(t) : null;
      const dt = ev ? ev.t : t;
      if (dt > 0) {
        for (const b of this.balls) {
          if (!b.on) continue;
          this.integrateBall(b, dt);
          if (b.w[0] || b.w[1] || b.w[2]) quatIntegrate(b.q, b.w, dt);
        }
        this.time += dt;
      }
      t -= dt;
      if (ev) { this.resolve(ev); guard++; }
      this.checkPockets();
    }
  }

  step(): void { this.advance(DT); }

  /** Прогнать удар до остановки (для тестов и бота) */
  run(maxTime?: number): void {
    const end = this.time + (maxTime || 60);
    while (this.isMoving() && this.time < end) this.advance(DT);
    this.settle();
  }
}
