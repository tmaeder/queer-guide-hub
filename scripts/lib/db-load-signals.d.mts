export interface Problems {
  errors: string[];
  warnings: string[];
}
export const SLOT_WARN_BYTES: number;
export const SLOT_FAIL_BYTES: number;
export const EXPECTED_SCOPED_TRIGGERS: number;
export function replicationSlotProblems(signals: unknown): Problems;
export function searchTriggerScopeProblems(signals: unknown): Problems;
