// Бот для свободной пирамиды («американки»): сам выбирает биток, шар, лузу, силу и винт.
// 1) Геометрия отбирает возможные прямые удары и свояки.
// 2) Физика точно наводит: с учётом отброса, сноса битка, подъёма кия и винта.
// 3) Каждый вариант силы и винта проигрывается до остановки шаров: законен ли удар по правилам,
//    что упало и что останется на столе для следующего удара (выход).
// 4) Для лучших ударов ищется окно направлений, в котором шар ещё падает, и бот бьёт в его середину.
// 5) Если забить трудно, ищется отыгрыш: законный удар, после которого сопернику нечего бить.
// Без DOM и без Math.random: при том же seed решения те же; бюджет — в шагах физики, а не во времени.

import { DEG, mulberry32, type PhysicsParams, type Rng, type Sim, type Snapshot, type Vec2 } from '../physics';
import { GAME_SPIN_MAX, clampSpin, clampToKitchen, isFree, kitchenLineX, type BreakChoice, type CompletionRule } from '../game';
import { Engine, type Outcome, type Shot } from './engine';
import { difficulty, enumerate, erf, pathClear, pocketAims, positionValue, potChance, type Candidate, type PocketAim, type ShotKind } from './geometry';
import { LEVELS, type BotLevel, type LevelSpec } from './levels';

export interface BotState {
  params: Partial<PhysicsParams>;
  snapshot: Snapshot;
  rule: CompletionRule;
  level: BotLevel;
  seed: number;
  /** Очки бота и соперника, до скольки играем */
  me: number;
  opp: number;
  target: number;
  /** Шар, которым разбивают (только разбой) */
  breakBall?: number;
}

export interface BotShot extends Shot {
  /** Куда поставить биток перед разбоем */
  place?: Vec2;
  /** Что задумано — для строки на экране */
  plan: string;
  /** Оценка вероятности забить (до разброса удара) */
  pPot: number;
  /** Сколько шагов физики потрачено на ход */
  work: number;
  /** Что за удар выбран (для статистики самоигры): вид, угол резки, путь битка и шара до лузы */
  info?: { kind: ShotKind; cutDeg: number; d1: number; d2: number; tol: number; cosCut: number; elev: number };
}

/** Как бот оценивает соперника: ошибка руки сильного игрока при выборе удара, градусы (как planSigma мастера) */
const OPP_SIGMA = 0.08;
/** Вес позиции после удара (выход на следующий шар) */
const LAMBDA = 0.8;
/** Чего стоит промах: соперник получает позицию */
const MISS = 0.45;
/** Нарушение: очко сопернику и его выбор */
const FOUL = 1.6;
/** Сколько стоит отдать удар сопернику из плохой для него позиции (выбор после нарушения) */
const GIVE_BASE = 0.45;
/** Сила удара по тому, с какой скоростью шар должен подойти к лузе, м/с */
const ARRIVE = { soft: 0.35, base: 0.7, firm: 1.3 };

const ballName = (num: number): string => (num === 0 ? 'цветной' : String(num));

function gauss(rnd: Rng): number {
  const u = Math.max(1e-12, rnd()), v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Сила, при которой забиваемый шар подойдёт к лузе со скоростью arrive */
function powerFor(sim: Sim, c: Candidate, arrive: number): number {
  const P = sim.P, mr = P.muRoll * 9.81;
  // дуплет: борт отнимает часть скорости
  const vAfter = 1.4 * Math.sqrt(arrive * arrive + 2 * mr * c.d2) / (c.kind === 'bank' ? 0.8 : 1);
  const frac = c.kind !== 'own' ? Math.max(0.12, c.cosCut) * 0.97 : Math.max(0.2, Math.sqrt(Math.max(0, 1 - c.cosCut * c.cosCut)));
  const vHit = vAfter / frac;
  const v0 = 1.4 * Math.sqrt(vHit * vHit + 2 * mr * c.d1);
  return Math.min(1, Math.max(0.06, Math.sqrt(Math.max(0, (v0 - 0.08) / (P.maxBallSpeed - 0.08)))));
}

interface Variant { name: string; arrive: number; a: number; b: number }

/**
 * Клапштос для свояка: сколько взять низа, чтобы биток подошёл к шару без вращения и ушёл по касательной.
 * Оттяжка гаснет на сукне со скоростью 2,5·μ·g; её должно хватить ровно на путь до шара.
 * Если и на второй линии не хватает, биток придёт с накатом — тогда берём предел.
 */
function stunB(sim: Sim, c: Candidate, power: number): number {
  const P = sim.P, g = 9.81, v0 = sim.ballSpeedFor(power);
  const mu = P.muSlide + P.muSlideK * v0 * 1.3, eff = P.spinEff / Math.sqrt(1 + Math.pow(v0 / P.spinFade, 2));
  const disc = v0 * v0 - 2 * mu * g * c.d1;
  const t = disc > 0 ? (v0 - Math.sqrt(disc)) / (mu * g) : v0 / (mu * g);
  const b = -(2.5 * mu * g * t) / (2.5 * eff * v0);
  return Math.max(-0.9 * GAME_SPIN_MAX, Math.min(0, b));
}

function variantsFor(spec: LevelSpec): Variant[] {
  const M = GAME_SPIN_MAX;
  const all: Variant[] = [
    { name: 'накатом', arrive: ARRIVE.base, a: 0, b: 0.15 * M },
    { name: 'с оттяжкой', arrive: ARRIVE.base, a: 0, b: -0.85 * M },
    { name: 'с сильным накатом', arrive: ARRIVE.base, a: 0, b: 0.75 * M },
    { name: 'мягко', arrive: ARRIVE.soft, a: 0, b: 0.15 * M },
    { name: 'резко', arrive: ARRIVE.firm, a: 0, b: 0 },
    { name: 'с левым винтом', arrive: ARRIVE.base, a: -0.6 * M, b: 0.1 * M },
    { name: 'с правым винтом', arrive: ARRIVE.base, a: 0.6 * M, b: 0.1 * M }
  ];
  return all.slice(0, Math.max(1, spec.variants));
}

/** Удар, подготовленный физикой: наведён так, что шар идёт в лузу */
interface Aimed {
  cand: Candidate;
  variant: Variant;
  shot: Shot;
  /** Оценка вероятности забить */
  p: number;
  /** Окно найдено физикой (а не оценено геометрией) */
  exact: boolean;
  outcome?: Outcome;
  value: number;
}

class Planner {
  readonly spec: LevelSpec;
  readonly eng: Engine;
  readonly aims: PocketAim[];
  /** Ошибка руки, с которой бот оценивает трудность удара при выборе (рад) — осторожнее, чем рука сильного бота */
  readonly sigma: number;
  readonly rnd: Rng;

  constructor(readonly st: BotState, budgetScale = 1) {
    this.spec = LEVELS[st.level];
    this.eng = new Engine(st.params, st.snapshot, Math.round(this.spec.budget * budgetScale));
    this.aims = pocketAims(this.eng.sim);
    this.sigma = this.spec.planSigma * DEG;
    this.rnd = mulberry32((st.seed ^ 0x9e3779b9) >>> 0);
  }

  /** Точка удара, доступная кию при этом направлении, в пределах 10 мм */
  spinAt(striker: number, angle: number, a: number, b: number): [number, number] {
    const zone = this.eng.reset().reachZone(striker, angle, 0.5);
    return clampSpin(zone, a, b, GAME_SPIN_MAX);
  }

  shotFor(c: Candidate, v: Variant, angle: number): Shot {
    const sim = this.eng.reset();
    const [a, b] = this.spinAt(c.striker, angle, v.a, v.b);
    const power = powerFor(sim, c, v.arrive);
    return { striker: c.striker, angle, power, a, b, elev: this.eng.elevFor(c.striker, angle, a, b) };
  }

  /** Поперечный промах забиваемого шара мимо цели при направлении кия angle (null — удар не задевает нужный шар) */
  miss(c: Candidate, v: Variant, angle: number): number | null {
    const s = this.shotFor(c, v, angle), pa = this.aims[c.pocket], T = pa.target;
    if (c.kind === 'bank') {
      const r0 = this.eng.contact(s);
      if (!r0 || r0.hit !== c.object) return null;
      return this.eng.approach(s, c.object, T, c.dir, 8, 1).lat;
    }
    if (c.kind === 'object') {
      const r = this.eng.contact(s);
      if (!r || r.hit !== c.object) return null;
      // насколько цель в лузе левее линии, по которой пошёл шар
      return r.dir[0] * (T[1] - r.obj[1]) - r.dir[1] * (T[0] - r.obj[0]);
    }
    const r0 = this.eng.contact(s);
    if (!r0 || r0.hit !== c.object) return null;
    const r = this.eng.approach(s, c.striker, T, c.dir);
    return r.lat;
  }

  /** Навести удар: направление кия, при котором шар идёт точно в цель (секущими, 2–6 прогонов); start — откуда начать */
  solve(c: Candidate, v: Variant, start = c.angle): number | null {
    const tolLat = 0.0004;
    let x0 = start, f0 = this.miss(c, v, x0);
    if (f0 === null) {
      // биток задел не тот шар — чуть сдвинем
      for (const d of [0.002, -0.002, 0.005, -0.005]) { const f = this.miss(c, v, start + d); if (f !== null) { x0 = start + d; f0 = f; break; } }
      if (f0 === null) return null;
    }
    if (Math.abs(f0) < tolLat) return x0;
    const slope = Math.max(0.05, c.d2 * (1 + c.d1 / (2 * this.eng.sim.R * Math.max(0.05, c.cosCut))));
    let h = Math.min(0.01, Math.max(2e-5, Math.abs(f0) / slope));
    let x1 = x0 + h, f1 = this.miss(c, v, x1);
    if (f1 === null || Math.abs(f1) > Math.abs(f0) * 1.5) {
      const xb = x0 - h, fb = this.miss(c, v, xb);
      if (fb !== null && (f1 === null || Math.abs(fb) < Math.abs(f1))) { x1 = xb; f1 = fb; }
    }
    if (f1 === null) return null;
    for (let it = 0; it < 5 && !this.eng.spent; it++) {
      if (Math.abs(f1) < tolLat) return x1;
      const den = f1 - f0;
      if (Math.abs(den) < 1e-12) break;
      let x2 = x1 - f1 * (x1 - x0) / den;
      if (Math.abs(x2 - x1) > 0.03) x2 = x1 + Math.sign(x2 - x1) * 0.03;
      let f2 = this.miss(c, v, x2);
      if (f2 === null) { x2 = (x1 + x2) / 2; f2 = this.miss(c, v, x2); if (f2 === null) break; }
      x0 = x1; f0 = f1; x1 = x2; f1 = f2;
      h = 0;
    }
    return Math.abs(f1) < tolLat * 3 ? x1 : null;
  }

  /** Падает ли шар при таком направлении */
  pots(c: Candidate, v: Variant, angle: number): boolean {
    const ball = c.kind === 'own' ? c.striker : c.object;
    return this.eng.fate(this.shotFor(c, v, angle), ball, 8, c.kind === 'bank' ? 1 : 0) === c.pocket;
  }

  /** Окно направлений, в котором шар падает: [нижняя, верхняя] граница */
  window(c: Candidate, v: Variant, center: number): [number, number] | null {
    const half = Math.max(c.tol, 2e-5);
    let c0 = center;
    if (!this.pots(c, v, c0)) {
      let found = NaN;
      for (const f of [0.5, -0.5, 1, -1]) { if (this.pots(c, v, center + f * half)) { found = center + f * half; break; } }
      if (isNaN(found)) return null;
      c0 = found;
    }
    const edge = (dir: number): number => {
      let inside = c0, outside = c0 + dir * half;
      for (let k = 0; k < 3 && this.pots(c, v, outside); k++) { inside = outside; outside = c0 + (outside - c0) * 2; }
      if (inside === outside) return inside;
      for (let i = 0; i < 3 && !this.eng.spent; i++) { const m = (inside + outside) / 2; if (this.pots(c, v, m)) inside = m; else outside = m; }
      return inside;
    };
    return [edge(-1), edge(1)];
  }

  /** Насколько хороша позиция для того, кто бьёт с разбросом sigma (рад) */
  value(end: Snapshot, sigma: number): number {
    const sim = this.eng.sim;
    sim.restore(end);
    const v = positionValue(sim, this.aims, sigma);
    sim.restore(this.eng.base);
    return v;
  }

  /** Чего стоит итог удара: забил — очки и позиция для продолжения; не забил — позиция соперника; нарушение — штраф */
  outcomeValue(o: Outcome): number {
    if (!o.legal) return -FOUL;
    if (o.potted.length) {
      if (this.st.me + o.potted.length >= this.st.target) return 10;
      return o.potted.length + LAMBDA * this.value(o.end, this.sigma);
    }
    return -0.9 * this.value(o.end, OPP_SIGMA * DEG);
  }

  /** Ценность удара: шар падает с вероятностью p (итог — outcome), промах стоит missVal */
  score(o: Outcome, p: number, target: number, missVal = -MISS): number {
    if (!o.legal) return -FOUL;
    if (!o.potted.includes(target)) return -MISS - 0.2;
    return p * this.outcomeValue(o) + (1 - p) * missVal;
  }

  describe(a: Aimed): string {
    const B = this.st.snapshot.balls, c = a.cand;
    const pk = this.aims[c.pocket].kind === 'corner' ? 'в угол' : 'в середину';
    const sb = ballName(B[c.striker].num);
    if (c.kind === 'own') return 'свояк ' + pk + ': бьёт ' + (B[c.striker].num === 0 ? 'цветным' : 'шаром ' + sb) + ' по ' + ballName(B[c.object].num) + ', ' + a.variant.name;
    if (c.kind === 'bank') return 'дуплет: ' + ballName(B[c.object].num) + ' от борта ' + pk + (B[c.striker].num === 0 ? ' цветным' : ' от ' + sb) + ', ' + a.variant.name;
    return ballName(B[c.object].num) + ' ' + pk + (B[c.striker].num === 0 ? ' цветным' : ' от ' + sb) + ', ' + a.variant.name;
  }

  /**
   * Отыгрыш: законный удар, после которого сопернику нечего бить.
   * Удар должен остаться законным и при обычной ошибке руки (сила ±2σ, прицел ±2σ), иначе он не годится.
   * force — искать, даже если бюджет хода уже потрачен (когда больше ударов нет).
   */
  safety(maxWork: number, force = false): Aimed | null {
    const sim = this.eng.reset(), R = sim.R, start = this.eng.steps;
    const pairs: Array<[number, number]> = [];
    for (const c of sim.balls) {
      if (!c.on) continue;
      for (const o of sim.balls) {
        if (!o.on || o === c) continue;
        if (Math.hypot(o.p[0] - c.p[0], o.p[1] - c.p[1]) < 1.6) pairs.push([c.id, o.id]);
      }
    }
    let best: Aimed | null = null;
    const offs = [0, 0.5, -0.5, 0.9, -0.9], powers = [0.3, 0.4, 0.5];
    const sp = Math.max(0.03, this.spec.powerSigma) * 2, sa = Math.max(0.02, this.spec.aimSigma) * 2 * DEG;
    for (let n = 0; n < 40 && pairs.length && this.eng.steps - start < maxWork && (force || !this.eng.spent); n++) {
      const [ci, oi] = pairs[Math.floor(this.rnd() * pairs.length)];
      this.eng.reset();
      const c = sim.balls[ci], o = sim.balls[oi];
      const off = offs[Math.floor(this.rnd() * offs.length)] * 2 * R, power = powers[Math.floor(this.rnd() * powers.length)];
      const base = Math.atan2(o.p[1] - c.p[1], o.p[0] - c.p[0]), d = Math.hypot(o.p[0] - c.p[0], o.p[1] - c.p[1]);
      const angle = base + Math.asin(Math.max(-0.99, Math.min(0.99, off / d)));
      const gh: Vec2 = [c.p[0] + Math.cos(angle) * Math.max(0, d - 2 * R), c.p[1] + Math.sin(angle) * Math.max(0, d - 2 * R)];
      if (!pathClear(sim, c.p, gh, c.id, o.id)) continue;
      const [a, b] = this.spinAt(ci, angle, 0, -0.3 * GAME_SPIN_MAX);
      const shot: Shot = { striker: ci, angle, power, a, b, elev: this.eng.elevFor(ci, angle, a, b) };
      const out = this.eng.full(shot, false, this.st.rule);
      if (!out.legal) continue;
      // рука дрогнула: слабее и чуть в сторону, сильнее и в другую — удар всё равно должен быть законным
      const weak = this.eng.full({ ...shot, power: power * (1 - sp), angle: angle + sa }, false, this.st.rule);
      if (!weak.legal) continue;
      const hard = this.eng.full({ ...shot, power: Math.min(1, power * (1 + sp)), angle: angle - sa }, false, this.st.rule);
      if (!hard.legal) continue;
      const value = Math.min(this.outcomeValue(out), this.outcomeValue(weak), this.outcomeValue(hard));
      const cand: Candidate = { kind: 'object', striker: ci, object: oi, pocket: 0, ghost: gh, angle, cosCut: 1, d1: d, d2: 0, dir: [1, 0], margin: 0, tol: 0, p: 0 };
      if (!best || value > best.value) best = { cand, variant: { name: 'отыгрыш', arrive: 0, a, b }, shot, p: 0, exact: true, outcome: out, value };
    }
    return best;
  }

  /** Главный выбор удара */
  plan(): BotShot {
    const spec = this.spec, eng = this.eng;
    const sim = eng.reset();
    // дуплеты — только у мастера и чемпиона и только когда прямого хорошего шара нет (как играют люди)
    let all = enumerate(sim, this.aims, this.sigma, true, false);
    if (spec.safety && (all.length === 0 || all[0].p < 0.5)) all = enumerate(sim, this.aims, this.sigma, true, true);
    // один вариант на тройку «биток — шар — луза»
    const seen = new Set<string>(), cands: Candidate[] = [];
    for (const c of all) {
      const key = c.kind + c.striker + ':' + c.object + ':' + c.pocket;
      if (seen.has(key)) continue;
      seen.add(key); cands.push(c);
      if (cands.length >= spec.candidates * 2) break;
    }
    // 1) навести базовый вариант и убедиться, что шар падает
    const base = variantsFor(spec)[0];
    const ready: Aimed[] = [];
    for (const c of cands) {
      if (ready.length >= spec.candidates || (eng.used > 0.35 && ready.length >= 2)) break;
      let v0 = base, ang: number | null = null;
      if (c.kind === 'own') {
        // свояк с накатом обычно не идёт: биток после касания загибает вперёд. Клапштос, затем оттяжка, затем центр
        const pw = powerFor(sim, c, ARRIVE.base);
        for (const b of [stunB(sim, c, pw), -0.85 * GAME_SPIN_MAX, 0]) {
          v0 = { name: b < -0.6 * GAME_SPIN_MAX ? 'с оттяжкой' : b < -0.02 ? 'клапштосом' : 'в центр', arrive: ARRIVE.base, a: 0, b };
          ang = this.solve(c, v0);
          if (ang !== null || eng.spent) break;
        }
      } else ang = this.solve(c, base);
      if (ang === null || !this.pots(c, v0, ang)) continue;
      const shot = this.shotFor(c, v0, ang);
      // кий поднят над бортом или шаром — бить труднее
      const p = potChance(c.tol, c.kind, c.cosCut, this.sigma, shot.elev);
      ready.push({ cand: c, variant: v0, shot, p, exact: false, value: -Infinity });
    }
    let bestP = ready.reduce((m, a) => Math.max(m, a.p), 0);
    // 2) отыгрыш, если забить трудно
    let safe: Aimed | null = null;
    if (spec.safety && bestP < 0.4) safe = this.safety(eng.budget * 0.3);
    // 3) варианты силы и винта для выхода: проигрываем до остановки, по кругу между лучшими ударами
    ready.sort((x, y) => y.p - x.p);
    const top = ready.slice(0, Math.min(4, ready.length));
    const options: Aimed[] = [];
    const vars = variantsFor(spec);
    for (let vi = 0; vi < vars.length && !eng.spent; vi++) {
      for (const a of top) {
        if (eng.spent) break;
        const v = vi === 0 ? a.variant : vars[vi];
        if (vi > 0 && a.cand.kind === 'own' && v.b > 0.5 * GAME_SPIN_MAX) continue;
        const ang = vi === 0 ? a.shot.angle : this.solve(a.cand, v, a.shot.angle);
        if (ang === null) continue;
        const shot = vi === 0 ? a.shot : this.shotFor(a.cand, v, ang);
        const target = a.cand.kind === 'own' ? a.cand.striker : a.cand.object;
        const out = eng.full(shot, false, this.st.rule);
        const opt: Aimed = { cand: a.cand, variant: v, shot, p: a.p, exact: false, outcome: out, value: 0 };
        opt.value = this.score(out, opt.p, target);
        options.push(opt);
      }
    }
    // 4) окно для лучших: бьём в середину окна, вероятность — по ширине окна
    options.sort((x, y) => y.value - x.value);
    if (spec.window) {
      for (const o of options.slice(0, 2)) {
        if (eng.spent || !o.outcome?.legal) continue;
        const w = this.window(o.cand, o.variant, o.shot.angle);
        if (!w) { o.value = -MISS; continue; }
        const mid = (w[0] + w[1]) / 2, half = (w[1] - w[0]) / 2;
        o.p = Math.max(0.02, erf(half / (this.sigma * difficulty(o.cand.cosCut, o.shot.elev) * Math.SQRT2)));
        o.exact = true;
        const target = o.cand.kind === 'own' ? o.cand.striker : o.cand.object;
        if (Math.abs(mid - o.shot.angle) > 1e-9) {
          o.shot = this.shotFor(o.cand, o.variant, mid);
          o.outcome = eng.full(o.shot, false, this.st.rule);
        }
        // рука ошибается и в силе: шар должен падать и чуть слабее, и чуть сильнее (у дуплета от силы зависит отскок)
        const ball = o.cand.kind === 'own' ? o.cand.striker : o.cand.object, rails = o.cand.kind === 'bank' ? 1 : 0;
        const dp = 2 * Math.max(0.02, spec.powerSigma);
        for (const k of [1 - dp, 1 + dp]) {
          if (eng.fate({ ...o.shot, power: Math.min(1, o.shot.power * k) }, ball, 8, rails) !== o.cand.pocket) o.p *= 0.55;
        }
        // а если промахнусь? По строгому правилу мягкий промах — нарушение; берём худший промах из двух сторон
        let missVal = -MISS;
        if (o.p < 0.995) {
          missVal = Infinity;
          for (const sgn of [1, -1]) {
            const ms = this.shotFor(o.cand, o.variant, mid + sgn * Math.max(1.3 * half, 2 * this.sigma));
            missVal = Math.min(missVal, this.outcomeValue(eng.full(ms, false, this.st.rule)));
          }
        }
        o.value = this.score(o.outcome!, o.p, target, missVal);
      }
      options.sort((x, y) => y.value - x.value);
    }
    let pick: Aimed | null = options.find(o => o.outcome?.legal && o.value > -FOUL) || null;
    if (safe && (!pick || safe.value > pick.value)) pick = safe;
    // забить нечего и отыгрыш не искали: хотя бы законный удар (так сыграет и новичок, а не стукнет наугад)
    if (!pick) { safe = this.safety(eng.budget * 0.5, true); pick = safe; }
    if (!pick) pick = this.fallback();
    bestP = pick.p;
    const plan = pick === safe ? 'отыгрыш' : this.describe(pick);
    const hard = pick === safe ? difficulty(1, pick.shot.elev) : difficulty(pick.cand.cosCut, pick.shot.elev);
    const out = this.execute(pick.shot, plan, bestP, undefined, hard);
    if (pick !== safe && pick.value > -FOUL) {
      const c = pick.cand;
      out.info = { kind: c.kind, cutDeg: Math.acos(Math.max(-1, Math.min(1, c.cosCut))) / DEG, d1: c.d1, d2: c.d2, tol: c.tol, cosCut: c.cosCut, elev: pick.shot.elev };
    }
    return out;
  }

  /** Ничего не нашлось: тихо в ближайший шар, чтобы хотя бы коснуться */
  fallback(): Aimed {
    const sim = this.eng.reset();
    let best: [number, number, number] | null = null;
    for (const c of sim.balls) if (c.on) for (const o of sim.balls) if (o.on && o !== c) {
      const d = Math.hypot(o.p[0] - c.p[0], o.p[1] - c.p[1]);
      if (pathClear(sim, c.p, o.p, c.id, o.id) && (!best || d < best[2])) best = [c.id, o.id, d];
    }
    const ci = best ? best[0] : sim.balls.find(b => b.on)?.id ?? 0;
    const oi = best ? best[1] : ci;
    const c = sim.balls[ci], o = sim.balls[oi];
    const angle = oi === ci ? 0 : Math.atan2(o.p[1] - c.p[1], o.p[0] - c.p[0]);
    const shot: Shot = { striker: ci, angle, power: 0.6, a: 0, b: 0, elev: this.eng.elevFor(ci, angle, 0, 0) };
    const cand: Candidate = { kind: 'object', striker: ci, object: oi, pocket: 0, ghost: o.p, angle, cosCut: 1, d1: 0, d2: 0, dir: [1, 0], margin: 0, tol: 0, p: 0 };
    return { cand, variant: { name: '', arrive: 0, a: 0, b: 0 }, shot, p: 0, exact: false, value: -FOUL };
  }

  /** Живая рука: разброс направления, силы и точки удара по уровню; hard — во сколько раз этот удар труднее обычного */
  execute(s: Shot, plan: string, pPot: number, place?: Vec2, hard = 1): BotShot {
    const spec = this.spec, rnd = mulberry32((this.st.seed * 2654435761) >>> 0);
    if (place) { this.eng.base = withBall(this.eng.base, s.striker, place); }
    const angle = s.angle + gauss(rnd) * spec.aimSigma * hard * DEG;
    const power = Math.min(1, Math.max(0.03, s.power * (1 + gauss(rnd) * spec.powerSigma)));
    const [a, b] = this.spinAt(s.striker, angle, s.a + gauss(rnd) * spec.spinSigma, s.b + gauss(rnd) * spec.spinSigma);
    const elev = this.eng.elevFor(s.striker, angle, a, b);
    return { striker: s.striker, angle, power, a, b, elev, place, plan, pPot, work: this.eng.steps };
  }

  /** Разбой: где поставить цветной в доме, куда и как бить */
  planBreak(): BotShot {
    const st = this.st, eng = this.eng, sim = eng.reset(), R = sim.R;
    const striker = st.breakBall ?? 0;
    const rest = sim.balls.filter(b => b.on && b.id !== striker);
    if (!rest.length) return this.execute({ striker, angle: 0, power: 0.5, a: 0, b: 0, elev: sim.P.cueElev }, 'разбой', 0);
    const apex = rest.reduce((m, b) => (b.p[0] < m.p[0] ? b : m));
    const kx = kitchenLineX(sim.P);
    const places: Vec2[] = [[kx - 0.06, 0], [kx - 0.06, 0.14], [kx - 0.06, -0.14], [kx - 0.25, 0.3], [kx - 0.25, -0.3], [kx - 0.25, 0]];
    const offs = [0.45, -0.45, 0, 0.9, -0.9];
    const powers = [0.92, 0.78];
    const order: Array<[number, number, number]> = [];
    for (let k = 0; k < places.length * offs.length * powers.length; k++) {
      // перебор вперемешку, чтобы и при малом бюджете попробовать разное
      order.push([k % places.length, Math.floor(k / places.length) % offs.length, Math.floor(k / (places.length * offs.length)) % powers.length]);
    }
    const base0 = eng.base;
    let best: { shot: Shot; place: Vec2; value: number; potted: number } | null = null;
    for (const [pi, oi, wi] of order) {
      if (eng.spent && best) break;
      const pl = clampToKitchen(sim, places[pi][0], places[pi][1]);
      eng.base = withBall(base0, striker, pl);
      const s2 = eng.reset();
      if (!isFree(s2, pl[0], pl[1], 0.0003, striker)) continue;
      const nx = -(apex.p[1] - pl[1]), ny = apex.p[0] - pl[0], nl = Math.hypot(nx, ny);
      const aimAt: Vec2 = [apex.p[0] + nx / nl * offs[oi] * R, apex.p[1] + ny / nl * offs[oi] * R];
      const angle = Math.atan2(aimAt[1] - pl[1], aimAt[0] - pl[0]);
      const [a, b] = this.spinAt(striker, angle, 0, 0.1 * GAME_SPIN_MAX);
      const shot: Shot = { striker, angle, power: powers[wi], a, b, elev: eng.elevFor(striker, angle, a, b) };
      const out = eng.full(shot, true, st.rule);
      let value: number;
      if (!out.legal) value = -FOUL;
      else if (out.potted.length) value = out.potted.length + LAMBDA * this.value(out.end, this.sigma);
      else value = -0.9 * this.value(out.end, OPP_SIGMA * DEG);
      if (!best || value > best.value) best = { shot, place: pl, value, potted: out.potted.length };
    }
    if (!best) {
      const pl = clampToKitchen(sim, kx - 0.15, 0);
      const angle = Math.atan2(apex.p[1] - pl[1], apex.p[0] - pl[0]);
      best = { shot: { striker, angle, power: 0.85, a: 0, b: 0, elev: sim.P.cueElev }, place: pl, value: 0, potted: 0 };
    }
    eng.base = withBall(base0, striker, best.place);
    return this.execute(best.shot, 'разбой', best.potted > 0 ? 0.5 : 0, best.place);
  }
}

/** Та же позиция, но шар id стоит в точке p */
function withBall(s: Snapshot, id: number, p: Vec2): Snapshot {
  return { time: s.time, balls: s.balls.map(b => (b.id === id ? { ...b, p: [p[0], p[1]] as Vec2, v: [0, 0] as Vec2, w: [0, 0, 0] as [number, number, number], on: true, pocket: -1 } : b)) };
}

export function planShot(st: BotState): BotShot { return new Planner(st).plan(); }
export function planBreak(st: BotState): BotShot { return new Planner(st, 0.8).planBreak(); }

/** Оценки позиции для решений после нарушения: сколько стоит бить самому и отдать удар */
function choices(st: BotState, snap: Snapshot): { self: number; give: number } {
  const p = new Planner({ ...st, snapshot: snap }, 0.01);
  const sim = p.eng.reset();
  const me = positionValue(sim, p.aims, p.sigma), opp = positionValue(sim, p.aims, OPP_SIGMA * DEG);
  return { self: me, give: GIVE_BASE - opp };
}

/** Штрафной шар, который бот снимает со стола после нарушения соперника */
export function pickPenaltyBall(st: BotState): number {
  let best = -1, bv = -Infinity;
  for (const b of st.snapshot.balls) {
    if (!b.on) continue;
    const snap: Snapshot = { time: st.snapshot.time, balls: st.snapshot.balls.map(x => (x.id === b.id ? { ...x, on: false, pocket: -2 } : x)) };
    const c = choices(st, snap), v = Math.max(c.self, c.give);
    if (v > bv) { bv = v; best = b.id; }
  }
  return best;
}

/** После нарушения соперника: бить самому или отдать удар */
export function decideAfterFoul(st: BotState): 'self' | 'give' {
  const c = choices(st, st.snapshot);
  return c.self >= c.give ? 'self' : 'give';
}

/** После неправильного разбоя соперника — один из четырёх вариантов */
export function decideAfterBadBreak(st: BotState): BreakChoice {
  const c = choices(st, st.snapshot);
  const opts: Array<[BreakChoice, number]> = [['play', c.self], ['make-play', c.give], ['rerack', 0.3], ['make-rerack', 0.25]];
  opts.sort((x, y) => y[1] - x[1]);
  return opts[0][0];
}
