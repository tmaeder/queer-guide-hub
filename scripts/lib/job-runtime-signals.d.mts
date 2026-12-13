export interface Problems {
  errors: string[];
  warnings: string[];
}
export const MAX_DUE_AGE_S: number;
export const LOW_PRIORITY_FROM: number;
export const MAX_LOW_PRIORITY_DUE_AGE_S: number;
export function maxDueAgeFor(priority: number | string): number;
export function jobRuntimeProblems(signals: unknown): Problems;
