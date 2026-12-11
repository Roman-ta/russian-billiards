// Задачи бота по имени — общие для потока (worker.ts) и для запасного пути в основном потоке

import { decideAfterBadBreak, decideAfterFoul, pickPenaltyBall, planBreak, planShot, type BotState } from './bot';

export type BotTask = 'shot' | 'break' | 'penalty' | 'foul-choice' | 'break-choice';
export interface BotRequest { id: number; kind: BotTask; state: BotState }

export function runTask(kind: BotTask, state: BotState): unknown {
  switch (kind) {
    case 'shot': return planShot(state);
    case 'break': return planBreak(state);
    case 'penalty': return pickPenaltyBall(state);
    case 'foul-choice': return decideAfterFoul(state);
    case 'break-choice': return decideAfterBadBreak(state);
  }
}
