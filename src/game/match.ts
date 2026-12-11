// Ход партии в американку: очередь, очки, штрафы, выбор после нарушения, разбой, партии матча.
// Чистая логика без экрана: экран спрашивает фазу и вызывает методы по действиям игроков.

import { mulberry32, type Sim } from '../physics';
import { judgeBreak, judgeShot, type CompletionRule, type Judgement } from './american';
import { kitchenDefault, placeBall, rackBalls, respot } from './geometry';
import type { ShotRecord } from './recorder';

export type PlayerIdx = 0 | 1;
export type Phase =
  /** Разбой: цветной шар с руки из дома */
  | 'break'
  /** Обычный удар любым шаром */
  | 'play'
  /** Соперник нарушителя снимает штрафной шар */
  | 'penalty'
  /** Соперник решает: бить самому или отдать удар нарушителю */
  | 'foul-choice'
  /** После неправильного разбоя: один из четырёх вариантов */
  | 'break-choice'
  | 'frame-over'
  | 'match-over';
export type BreakChoice = 'play' | 'make-play' | 'rerack' | 'make-rerack';

export interface MatchOptions {
  names: [string, string];
  /** Очков до победы в партии */
  target?: number;
  /** Партий до победы в матче */
  framesToWin?: number;
  rule?: CompletionRule;
  seed?: number;
}

export interface Verdict {
  foul: boolean;
  /** Что произошло — для строки сообщений */
  text: string;
  /** Причина нарушения без последствий — для панели выбора; пусто, если нарушения нет */
  reason: string;
  /** Номера засчитанных шаров */
  scored: number[];
  /** Номера выставленных обратно шаров */
  respotted: number[];
  judgement: Judgement;
}

const other = (p: PlayerIdx): PlayerIdx => (p === 0 ? 1 : 0);
const ballName = (num: number): string => (num === 0 ? 'цветной' : String(num));

/** Партия в виде простых данных: для сохранения и восстановления */
export interface MatchData {
  names: [string, string]; target: number; framesToWin: number; rule: CompletionRule;
  score: [number, number]; frames: [number, number]; current: PlayerIdx; breaker: PlayerIdx; phase: Phase;
  offender: PlayerIdx | null; frameNo: number; breakBall: number; lastVerdict: Verdict | null;
  afterPenalty: 'foul-choice' | 'break-choice'; seed: number;
}

export class Match {
  readonly names: [string, string];
  readonly target: number;
  readonly framesToWin: number;
  readonly rule: CompletionRule;
  score: [number, number] = [0, 0];
  frames: [number, number] = [0, 0];
  current: PlayerIdx = 0;
  breaker: PlayerIdx;
  phase: Phase = 'break';
  /** Кто нарушил последним */
  offender: PlayerIdx | null = null;
  frameNo = 0;
  /** Индекс шара, которым разбивают */
  breakBall = 0;
  lastVerdict: Verdict | null = null;
  private afterPenalty: 'foul-choice' | 'break-choice' = 'foul-choice';
  private seed: number;

  constructor(opts: MatchOptions) {
    this.names = opts.names;
    this.target = opts.target ?? 8;
    this.framesToWin = opts.framesToWin ?? 1;
    this.rule = opts.rule ?? 'fbsr2025';
    this.seed = (opts.seed ?? Date.now()) >>> 0;
    // жребий на первый разбой
    this.breaker = mulberry32(this.seed)() < 0.5 ? 0 : 1;
  }

  get opponent(): PlayerIdx { return other(this.current); }

  toData(): MatchData {
    return { names: [this.names[0], this.names[1]], target: this.target, framesToWin: this.framesToWin, rule: this.rule,
      score: [this.score[0], this.score[1]], frames: [this.frames[0], this.frames[1]], current: this.current, breaker: this.breaker,
      phase: this.phase, offender: this.offender, frameNo: this.frameNo, breakBall: this.breakBall, lastVerdict: this.lastVerdict,
      afterPenalty: this.afterPenalty, seed: this.seed };
  }

  static fromData(d: MatchData): Match {
    const m = new Match({ names: d.names, target: d.target, framesToWin: d.framesToWin, rule: d.rule, seed: d.seed });
    m.score = [d.score[0], d.score[1]]; m.frames = [d.frames[0], d.frames[1]];
    m.current = d.current; m.breaker = d.breaker; m.phase = d.phase; m.offender = d.offender;
    m.frameNo = d.frameNo; m.breakBall = d.breakBall; m.lastVerdict = d.lastVerdict; m.afterPenalty = d.afterPenalty;
    return m;
  }
  /** Победитель партии (когда она окончена) */
  get frameWinner(): PlayerIdx | null {
    if (this.score[0] >= this.target) return 0;
    if (this.score[1] >= this.target) return 1;
    return null;
  }

  /** Новая партия: 15 белых шаров пирамидой, цветной — в доме */
  startFrame(sim: Sim): void {
    sim.clear();
    sim.addBall(0, ...kitchenDefault(sim.P));
    const ids: number[] = [];
    for (let n = 1; n <= 15; n++) ids.push(sim.addBall(n, 0, 0).id);
    rackBalls(sim, ids, this.seed + 7919 * (this.frameNo + 1));
    this.breakBall = 0;
    this.score = [0, 0];
    this.current = this.breaker;
    this.offender = null;
    this.lastVerdict = null;
    this.phase = 'break';
  }

  /** Подвести итог удара. rec — запись удара (ShotRecorder) */
  afterShot(sim: Sim, rec: ShotRecord): Verdict {
    const isBreak = this.phase === 'break';
    const j = isBreak ? judgeBreak(rec) : judgeShot(rec, this.rule);
    const nums = j.potted.map(i => sim.balls[i].num);
    const me = this.names[this.current], opp = this.names[this.opponent];
    let v: Verdict;
    if (j.contact && j.completed) {
      this.score[this.current] += j.potted.length;
      const parts: string[] = [];
      if (isBreak) parts.push('Разбой правильный: ' + j.why + '.');
      if (nums.length) parts.push((nums.length === 1 ? 'Забит ' : 'Забиты: ') + nums.map(ballName).join(', ') + (j.potted.includes(rec.striker) ? ' (свояк)' : '') + '.');
      v = { foul: false, text: '', reason: '', scored: nums, respotted: [], judgement: j };
      if (this.frameWinner !== null) {
        this.finishFrame();
        parts.push(me + ' набирает ' + this.score[this.current] + ' и выигрывает партию.');
      } else if (nums.length) {
        parts.push(me + ' бьёт снова.');
        this.phase = 'play';
      } else {
        if (!isBreak) parts.push('Шар не забит.');
        parts.push('Бьёт ' + opp + '.');
        this.current = this.opponent;
        this.phase = 'play';
      }
      v.text = parts.join(' ');
    } else {
      // нарушение: забитые шары выставляются, соперник снимает штрафной шар (п. 1.22, 1.25, 2.7)
      respot(sim, j.potted);
      this.offender = this.current;
      this.afterPenalty = isBreak ? 'break-choice' : 'foul-choice';
      const what = isBreak ? 'Неправильный разбой: ' + j.why + '.' : 'Нарушение: ' + j.why + '.';
      const back = nums.length ? ' ' + (nums.length === 1 ? 'Шар ' : 'Шары ') + nums.map(ballName).join(', ') + ' выставлен' + (nums.length === 1 ? '' : 'ы') + ' обратно.' : '';
      v = { foul: true, text: what + back + ' ' + opp + ' снимает штрафной шар.', reason: what + back, scored: [], respotted: nums, judgement: j };
      this.phase = 'penalty';
      if (!sim.balls.some(b => b.on)) this.awardPenalty(null, sim);
    }
    this.lastVerdict = v;
    return v;
  }

  /** Соперник нарушителя снимает штрафной шар со стола себе на полку */
  takePenalty(sim: Sim, id: number): boolean {
    if (this.phase !== 'penalty') return false;
    const b = sim.balls[id];
    if (!b || !b.on) return false;
    this.awardPenalty(id, sim);
    return true;
  }

  private awardPenalty(id: number | null, sim: Sim): void {
    if (id !== null) {
      const b = sim.balls[id];
      b.on = false; b.pocket = -2; b.v = [0, 0]; b.w = [0, 0, 0];
    }
    const taker = other(this.offender ?? this.current);
    this.score[taker] += 1;
    if (this.frameWinner !== null) { this.current = taker; this.finishFrame(); return; }
    this.phase = this.afterPenalty;
  }

  /** После нарушения: соперник бьёт сам или отдаёт удар нарушителю (п. 1.6) */
  chooseAfterFoul(choice: 'self' | 'give'): void {
    if (this.phase !== 'foul-choice' || this.offender === null) return;
    this.current = choice === 'self' ? other(this.offender) : this.offender;
    this.offender = null;
    this.phase = 'play';
  }

  /** После неправильного разбоя (п. 1.12.2) */
  chooseAfterBadBreak(sim: Sim, choice: BreakChoice): void {
    if (this.phase !== 'break-choice' || this.offender === null) return;
    const victim = other(this.offender);
    if (choice === 'rerack' || choice === 'make-rerack') {
      // заново: все шары со стола в пирамиду (неполную, если штрафной шар снят), биток — в дом
      const striker = sim.balls[this.breakBall]?.on ? this.breakBall : sim.balls.find(b => b.on)?.id ?? 0;
      this.breakBall = striker;
      const ids = sim.balls.filter(b => b.on && b.id !== striker).map(b => b.id);
      rackBalls(sim, ids, this.seed + 104729 * (this.frameNo + 1) + ids.length);
      placeBall(sim.balls[striker], kitchenDefault(sim.P));
      this.current = choice === 'rerack' ? victim : this.offender;
      this.phase = 'break';
    } else {
      this.current = choice === 'play' ? victim : this.offender;
      this.phase = 'play';
    }
    this.offender = null;
  }

  private finishFrame(): void {
    const w = this.frameWinner;
    if (w === null) return;
    this.frames[w]++;
    this.phase = this.frames[w] >= this.framesToWin ? 'match-over' : 'frame-over';
  }

  /** Следующая партия матча: разбивают по очереди */
  nextFrame(sim: Sim): void {
    if (this.phase !== 'frame-over') return;
    this.frameNo++;
    this.breaker = other(this.breaker);
    this.startFrame(sim);
  }
}
