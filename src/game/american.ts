// Судейство свободной пирамиды («американки») по официальным правилам
// (правила вида спорта «Бильярдный спорт», Минспорт России; «Общие правила пирамиды» ФБСР от 01.01.2025).

import type { ShotEvent, ShotRecord } from './recorder';

/**
 * Правило «правильно завершённого удара» (п. 20):
 * fbsr2025 — строгое турнирное; simple — упрощённое: после соударения шар упал или коснулся борта.
 */
export type CompletionRule = 'fbsr2025' | 'simple';

export interface Judgement {
  /** Биток коснулся прицельного шара */
  contact: boolean;
  /** Удар правильный (для разбоя — разбой правильный) */
  completed: boolean;
  /** Почему удар правильный или в чём нарушение — по-человечески */
  why: string;
  /** Индексы шаров, упавших за удар */
  potted: number[];
}

type Contact = Extract<ShotEvent, { k: 'contact' }>;
const side = (x: number): -1 | 0 | 1 => (x > 0 ? 1 : x < 0 ? -1 : 0);
/** «3 шара», «5 шаров» */
const balls = (n: number): string => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? 'шар' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'шара' : 'шаров');

/** Первое касание битком прицельного шара: с него начинается всё, что учитывают правила */
function firstContact(rec: ShotRecord): number {
  return rec.events.findIndex(e => e.k === 'contact' && (e.a === rec.striker || e.b === rec.striker));
}

function pottedOf(rec: ShotRecord): number[] {
  return rec.events.filter((e): e is Extract<ShotEvent, { k: 'pot' }> => e.k === 'pot').map(e => e.ball);
}

/** Разбой (п. 12.1): забит шар; или три разных шара коснулись бортов; или два коснулись и ещё один пересёк центральную линию */
export function judgeBreak(rec: ShotRecord): Judgement {
  const potted = pottedOf(rec), i0 = firstContact(rec);
  if (i0 < 0) return { contact: false, completed: false, why: 'биток не коснулся пирамиды', potted };
  const W = rec.events.slice(i0);
  if (W.some(e => e.k === 'pot')) return { contact: true, completed: true, why: 'шар забит', potted };
  const rails = new Set<number>(), crosses = new Set<number>();
  for (const e of W) {
    if (e.k === 'rail') rails.add(e.ball);
    else if (e.k === 'cross') crosses.add(e.ball);
  }
  if (rails.size >= 3) return { contact: true, completed: true, why: balls(rails.size) + ' коснулись бортов', potted };
  if (rails.size >= 2 && [...crosses].some(b => !rails.has(b))) {
    return { contact: true, completed: true, why: 'два шара коснулись бортов, ещё один пересёк центральную линию', potted };
  }
  const n = rails.size;
  return { contact: true, completed: false, potted,
    why: (n === 0 ? 'ни один шар не коснулся борта' : n === 1 ? 'борта коснулся только один шар' : 'борта коснулись только два шара, и ни один другой не пересёк центральную линию') };
}

/** Обычный удар: биток должен коснуться прицельного шара, затем удар должен правильно завершиться (п. 20) */
export function judgeShot(rec: ShotRecord, rule: CompletionRule): Judgement {
  const potted = pottedOf(rec), i0 = firstContact(rec);
  if (i0 < 0) return { contact: false, completed: false, why: 'биток не коснулся ни одного шара', potted };
  const W = rec.events.slice(i0);
  if (W.some(e => e.k === 'pot')) return { contact: true, completed: true, why: 'шар забит', potted };
  if (rule === 'simple') {
    return W.some(e => e.k === 'rail')
      ? { contact: true, completed: true, why: 'шар коснулся борта', potted }
      : { contact: true, completed: false, why: 'после соударения ни один шар не коснулся борта', potted };
  }
  const ok = fbsrCondition(W, rec);
  return ok
    ? { contact: true, completed: true, why: ok, potted }
    : { contact: true, completed: false, potted,
      why: 'удар не завершён: после соударения ни один шар не дошёл от борта до другого борта, не пересёк центральную линию до борта и не пересёк её после борта' };
}

/**
 * Условия (2)–(4) п. 20 в редакции 2025 года. События должны идти именно в этом порядке (примечание 1).
 * Возвращает, какое условие выполнено, или null.
 */
function fbsrCondition(W: ShotEvent[], rec: ShotRecord): string | null {
  const involves = (e: ShotEvent, x: number) => (e.k === 'contact' ? e.a === x || e.b === x : e.ball === x);
  const other = (e: Contact, x: number) => (e.a === x ? e.b : e.a);
  const posOf = (e: Contact, x: number) => (e.a === x ? e.pa : e.pb);
  // шар стоит вплотную к борту: был у борта до удара и до этого касания его никто не трогал
  const standing = (y: number, idx: number): boolean => {
    if (rec.frozen[y] === -1) return false;
    for (let k = 0; k < idx; k++) { const e = W[k]; if (e.k === 'contact' && (e.a === y || e.b === y)) return false; }
    return true;
  };
  // что «довёл» шар x до шара y: события y после касания j — до его касания с третьим шаром включительно
  const driven = (x: number, y: number, j: number): Array<{ e: ShotEvent; idx: number }> => {
    const out: Array<{ e: ShotEvent; idx: number }> = [];
    for (let k = j + 1; k < W.length; k++) {
      const e = W[k];
      if (!involves(e, y)) continue;
      out.push({ e, idx: k });
      if (e.k === 'contact' && other(e, y) !== x) break;
    }
    return out;
  };
  const n = rec.frozen.length;
  for (let x = 0; x < n; x++) {
    for (let i = 0; i < W.length; i++) {
      const s = W[i];
      if (!involves(s, x)) continue;
      if (s.k === 'rail') {
        const c1 = s.rail;
        for (let k = i + 1; k < W.length; k++) {
          const e = W[k];
          if (!involves(e, x)) continue;
          if (e.k === 'rail' && e.rail !== c1) return 'шар отразился от борта и коснулся другого борта';
          if (e.k === 'cross') return 'шар отразился от борта и пересёк центральную линию';
          if (e.k !== 'contact') continue;
          const y = other(e, x);
          if (standing(y, k) && rec.frozen[y] !== c1) return 'шар отразился от борта и коснулся шара у другого борта';
          const px = side(posOf(e, x)[0]), py = side(posOf(e, y)[0]);
          if (py === 0 || (px !== 0 && py !== px)) return 'шар отразился от борта и коснулся шара за центральной линией';
          for (const { e: d, idx } of driven(x, y, k)) {
            if (d.k === 'rail' && d.rail !== c1) return 'шар отразился от борта и довёл другой шар до другого борта';
            if (d.k === 'cross') return 'шар отразился от борта и перекатил другой шар через центральную линию';
            if (d.k === 'contact' && other(d, y) !== x) {
              const z = other(d, y);
              if (standing(z, idx) && rec.frozen[z] !== c1) return 'шар отразился от борта и довёл другой шар до шара у другого борта';
              const qy = side(posOf(d, y)[0]), qz = side(posOf(d, z)[0]);
              if (qz === 0 || (qy !== 0 && qz !== qy)) return 'шар отразился от борта и довёл другой шар до шара за центральной линией';
            }
          }
        }
      } else if (s.k === 'cross') {
        for (let k = i + 1; k < W.length; k++) {
          const e = W[k];
          if (!involves(e, x)) continue;
          if (e.k === 'rail') return 'шар пересёк центральную линию и коснулся борта';
          if (e.k !== 'contact') continue;
          const y = other(e, x);
          if (standing(y, k)) return 'шар пересёк центральную линию и коснулся шара у борта';
          for (const { e: d, idx } of driven(x, y, k)) {
            if (d.k === 'rail') return 'шар пересёк центральную линию и довёл другой шар до борта';
            if (d.k === 'contact' && other(d, y) !== x && standing(other(d, y), idx)) {
              return 'шар пересёк центральную линию и довёл другой шар до шара у борта';
            }
          }
        }
      }
    }
  }
  return null;
}
