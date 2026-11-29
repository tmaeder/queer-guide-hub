import { describe, expect, it } from 'vitest';
import { parseKnowledgeModelOutput } from '../../../../supabase/functions/_shared/knowledge-model-output';
import { normalizeEvaluation } from '../../../../supabase/functions/_shared/knowledge-editorial-policy';

describe('knowledge model response parsing', () => {
  const verdict = { claims_supported: false, rubric: { clarity: 3 } };
  it.each([
    JSON.stringify(verdict),
    `Here is the assessment:\n\`\`\`json\n${JSON.stringify(verdict)}\n\`\`\``,
    `Here is the assessment: ${JSON.stringify(verdict)} End of assessment.`,
  ])('preserves the returned verdict through provider wrappers', (content) => {
    expect(parseKnowledgeModelOutput(content)).toEqual(verdict);
    expect(normalizeEvaluation(parseKnowledgeModelOutput(content)).checks.claims_supported).toBe(false);
  });
  it.each(['Here is the assessment', '{"claims_supported": true', 'null', '[]'])('rejects unusable output: %s', (content) => {
    expect(() => parseKnowledgeModelOutput(content)).toThrow('complete JSON object');
  });
  it('does not turn missing verdicts or scores into passing checks', () => {
    const result = normalizeEvaluation(parseKnowledgeModelOutput('Here is the result: {}'));
    expect(result.checks.claims_supported).toBe(false);
    expect(result.rubric.clarity).toBe(0);
  });
});
