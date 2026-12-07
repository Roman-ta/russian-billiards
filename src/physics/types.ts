// Типы состояния симуляции и событий

import type { Quat, Vec2, Vec3 } from './math';
import type { RailId } from './table';

export interface Ball {
  /** Индекс в массиве шаров */
  id: number;
  /** Номер шара: 0 — биток */
  num: number;
  /** Положение центра, м */
  p: Vec2;
  /** Скорость, м/с */
  v: Vec2;
  /** Угловая скорость, рад/с (x, y — накат/оттяжка и наклон оси, z — боковое вращение) */
  w: Vec3;
  /** Ориентация (для отрисовки номера) */
  q: Quat;
  /** На столе ли шар */
  on: boolean;
  /** В какую лузу упал, −1 — на столе */
  pocket: number;
  potTime: number;
  potV: Vec2;
  /** Когда шар оказался над провалом, −1 — не над провалом */
  holeT: number;
}

/**
 * События для звука, правил и линий прицела. Пишутся все касания, даже самые тихие:
 * для судейства важен сам факт касания (звук отсекает тихие по скорости).
 */
export type SimEvent =
  | { type: 'cue'; i: number; speed: number; miscue: boolean }
  /** Касание шаров; pi, pj — где стояли центры шаров в момент касания */
  | { type: 'ball'; i: number; j: number; speed: number; time: number; pi: Vec2; pj: Vec2 }
  /** Касание борта или губки; rail — какой это борт */
  | { type: 'cushion'; i: number; speed: number; time: number; jaw: boolean; rail: RailId }
  | { type: 'pocket'; i: number; pocket: number; speed: number; time: number };

/** Ближайшее касание внутри шага: шар–шар, шар–отрезок, шар–закругление губки */
export type ContactEvent =
  | { type: 'bb'; i: number; j: number; t: number }
  | { type: 'seg'; i: number; k: number; t: number }
  | { type: 'arc'; i: number; k: number; t: number };

export type BallSnapshot = Omit<Ball, 'holeT'> & { holeT?: number };
export interface Snapshot { time: number; balls: BallSnapshot[] }

/** Исход кикса: доля скорости, доля вращения, увод в градусах */
export interface Miscue { speed: number; spin: number; dev: number }

export interface StrikeOptions {
  /** Подъём кия, градусы (по умолчанию обычный cueElev) */
  elev?: number;
  miscue?: Miscue | null;
}

export interface StrikeResult {
  ballSpeed: number; topspin: number; side: number; squirtDeg: number; elevDeg: number;
  miscue: boolean; spinEff: number; tableLoss: number;
}

/** Что мешает кию: номер шара или борт */
export type Blocker = number | 'rail' | null;
export interface Clearance { margin: number; who: Blocker }
export interface ElevationResult { elevDeg: number; blocker: Blocker; ok: boolean }

/**
 * Доступная часть шара: для столбцов a = a0 + k·da нижняя граница b (Infinity — столбец недоступен).
 * steep — удар «с горы», только верхняя половина.
 */
export interface ReachZone {
  a0: number; da: number; bmin: number[];
  steep: boolean; limited: boolean; blocker: Blocker; elevDeg: number;
}
