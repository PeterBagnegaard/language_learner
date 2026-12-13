import { z } from 'zod';

export const writtenFindingProposalSchema = z.strictObject({
  turnId: z.string().uuid(),
  quote: z.string().min(1).max(4_000),
  explanation: z.string().min(1).max(2_000),
  suggestedCorrection: z.string().max(4_000).nullable(),
  status: z.enum(['supported', 'uncertain']),
  reason: z.string().min(1).max(2_000),
});
export const writtenAnalysisSchema = z.strictObject({
  findings: z.array(writtenFindingProposalSchema).max(4),
});
export const writtenFindingSchema = writtenFindingProposalSchema.extend({
  id: z.string().uuid(),
});
export type WrittenFinding = z.infer<typeof writtenFindingSchema>;
export function validateWrittenFindings(
  findings: readonly z.infer<typeof writtenFindingProposalSchema>[],
  turns: readonly { id: string; speaker: string; liveTranscript: string }[],
) {
  const seen = new Set<string>();
  for (const finding of findings) {
    const turn = turns.find((turn) => turn.id === finding.turnId);
    if (
      !turn ||
      turn.speaker !== 'learner' ||
      !turn.liveTranscript.includes(finding.quote)
    )
      throw new Error(
        'Written finding must quote exact learner message evidence',
      );
    const key = JSON.stringify([
      finding.turnId,
      finding.quote,
      finding.explanation,
    ]);
    if (seen.has(key)) throw new Error('Duplicate written finding');
    seen.add(key);
  }
}
export function validateEvaluationMode(
  mode: 'speech' | 'text' | undefined,
  strategy: string,
) {
  if (((mode ?? 'speech') === 'text') !== (strategy === 'written_text_v1'))
    throw new Error('Evaluation strategy does not match conversation mode');
}
