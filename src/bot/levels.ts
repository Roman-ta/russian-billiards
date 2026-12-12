// Уровни бота: насколько точно он бьёт и насколько глубоко думает.
// Точность — разброс удара (как у живого игрока), глубина — сколько вариантов он проверяет физикой.

export type BotLevel = 'novice' | 'amateur' | 'master' | 'champion';

export interface LevelSpec {
  /** Название для меню */
  title: string;
  /** Разброс направления удара, градусы (одно стандартное отклонение) */
  aimSigma: number;
  /**
   * С какой ошибкой руки бот оценивает трудность, когда выбирает удар, градусы.
   * Как у живого игрока: даже чемпион берёт подставку и прямой, а не тонкую резку через весь стол,
   * хотя и её, скорее всего, забил бы. Поэтому у сильных уровней эта оценка осторожнее, чем их рука.
   */
  planSigma: number;
  /** Разброс силы, доля от силы */
  powerSigma: number;
  /** Разброс точки удара, доли радиуса */
  spinSigma: number;
  /** Сколько лучших ударов проверять физикой */
  candidates: number;
  /** Сколько вариантов силы и винта пробовать ради выхода на следующий шар */
  variants: number;
  /** Ищет ли окно, в котором шар падает, и бьёт в его середину */
  window: boolean;
  /** Играет ли отыгрыш, когда забить трудно */
  safety: boolean;
  /** Бюджет на ход — шаги физики (1 шаг = 1 мс на столе); одинаков на любом устройстве */
  budget: number;
}

export const LEVELS: Record<BotLevel, LevelSpec> = {
  novice: { title: 'Новичок', aimSigma: 0.12, planSigma: 0.14, powerSigma: 0.12, spinSigma: 0.04, candidates: 4, variants: 1, window: false, safety: false, budget: 30000 },
  amateur: { title: 'Любитель', aimSigma: 0.05, planSigma: 0.1, powerSigma: 0.07, spinSigma: 0.02, candidates: 6, variants: 3, window: true, safety: false, budget: 90000 },
  master: { title: 'Мастер', aimSigma: 0.022, planSigma: 0.08, powerSigma: 0.04, spinSigma: 0.01, candidates: 8, variants: 5, window: true, safety: true, budget: 180000 },
  champion: { title: 'Чемпион', aimSigma: 0.01, planSigma: 0.07, powerSigma: 0.02, spinSigma: 0.005, candidates: 10, variants: 7, window: true, safety: true, budget: 300000 }
};

export const LEVEL_ORDER: BotLevel[] = ['novice', 'amateur', 'master', 'champion'];
