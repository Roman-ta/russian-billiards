// Бот: играет за соперника на той же физике и по тем же правилам. Без экрана — работает в Web Worker и в тестах.

export { LEVELS, LEVEL_ORDER, type BotLevel, type LevelSpec } from './levels';
export { planShot, planBreak, pickPenaltyBall, decideAfterFoul, decideAfterBadBreak, type BotState, type BotShot } from './bot';
export { Engine, type Shot, type Outcome } from './engine';
export { enumerate, positionValue, pocketAims, potChance, difficulty, type Candidate } from './geometry';
export { runTask, type BotTask, type BotRequest } from './tasks';
