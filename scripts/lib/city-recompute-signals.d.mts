export interface Problems {
  errors: string[];
  warnings: string[];
}
export const JOBS: string[];
export const MAX_SUCCESS_AGE_H: number;
export const DRAIN_FLOOR: number;
export function cityRecomputeProblems(signals: unknown, now?: number): Problems;
