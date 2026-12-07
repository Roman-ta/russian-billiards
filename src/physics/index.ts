// Физическое ядро русского бильярда (пирамиды). Единицы СИ, начало координат — центр стола.

export { G, DT, DEG, CUE } from './constants';
export { defaultParams, type PhysicsParams } from './params';
export { clamp, unit, mulberry32, randomOrientation, quatRotate, type Vec2, type Vec3, type Quat, type Rng } from './math';
export { buildTable, RAIL_SEGS, type Table, type Pocket, type Jaw, type Seg, type Arc, type Piece, type RailId } from './table';
export { Sim } from './sim';
export { miscueRisk, miscueOutcome, MISCUE_SAFE, MISCUE_EDGE } from './miscue';
export { predictShot, type Prediction } from './predict';
export { rackPositions, type RackBall } from './rack';
export type {
  Ball, SimEvent, Snapshot, Miscue, StrikeOptions, StrikeResult, Blocker, Clearance, ElevationResult, ReachZone
} from './types';
