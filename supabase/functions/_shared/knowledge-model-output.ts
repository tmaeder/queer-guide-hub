import { extractJsonCandidates } from "./json-extract.ts";

/** Accept JSON wrapped in provider prose without repairing or inventing verdicts. */
export function parseKnowledgeModelOutput(content: string): Record<string, unknown> {
  const candidates = [content.trim(), ...extractJsonCandidates(content)];
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === "object" && !Array.isArray(value)) return value;
    } catch { /* Try a complete extracted object; incomplete JSON remains an error. */ }
  }
  throw new Error("Knowledge assessment did not return a complete JSON object");
}
