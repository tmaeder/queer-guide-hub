export interface Problems {
  errors: string[];
  warnings: string[];
}
export function i18nWriteProblems(signals: unknown): Problems;
