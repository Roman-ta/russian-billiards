// Правила и ход партии. Без экрана: используется игровым экраном, ботом и (позже) сервером.

export { ShotRecorder, type ShotRecord, type ShotEvent } from './recorder';
export { judgeBreak, judgeShot, type CompletionRule, type Judgement } from './american';
export { Match, type MatchOptions, type MatchData, type Phase, type BreakChoice, type PlayerIdx, type Verdict } from './match';
export { kitchenLineX, backSpot, kitchenDefault, clampToKitchen, isFree, respot, rackSpots, rackBalls } from './geometry';
export { GAME_SPIN_MAX, zoneBmin, clampSpin } from './spin';
