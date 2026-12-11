export interface Problems {
  errors: string[];
  warnings: string[];
}
export const MAX_DUE_AGE_S: number;
export function jobRuntimeProblems(signals: unknown): Problems;
