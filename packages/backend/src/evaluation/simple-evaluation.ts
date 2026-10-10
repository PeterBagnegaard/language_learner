import { z } from 'zod';

export const simpleErrorSchema = z.strictObject({
  evidence: z.string().min(1).max(500),
  description: z.string().min(1).max(500),
  suggested_correction: z.string().max(500),
});
export const simpleDetectionSchema = z.strictObject({
  errors: z.array(simpleErrorSchema).max(100),
});
export const simpleAudioDetectionSchema = simpleDetectionSchema.extend({
  heardText: z.string().max(20000),
});
// Historical findings retain their original limits and optional uncertainty.
// New detector responses use the smaller, error-only schema above.
export const simpleCandidateSchema = z.strictObject({
  evidence: z.string().min(1).max(4000),
  description: z.string().min(1).max(4000),
  uncertainty: z.string().min(1).max(2000).nullable().optional(),
  suggested_correction: z.string().max(500).optional(),
  id: z.string().min(1),
  source: z.enum(['transcript', 'audio']),
});
const storedDecisionSchema = z.strictObject({
  candidateIds: z.array(z.string().min(1)).max(200),
  status: z.enum(['supported', 'uncertain', 'not_an_error']),
  evidence: z.string().min(1).max(4000),
  description: z.string().max(4000),
  reason: z.string().min(1).max(4000),
});
export const simpleDecisionSchema = z.strictObject({
  status: z.enum(['supported', 'uncertain', 'not_an_error']),
  error: z.string().min(1).max(4000),
  suggested_correction: z.string().max(4000),
  reason: z.string().min(1).max(4000),
});
export const simpleAdjudicationSchema = z.strictObject({
  learning_opportunities: z.array(simpleDecisionSchema).max(200),
});
export const simpleFindingSchema = storedDecisionSchema.extend({
  id: z.string().uuid(),
  windowId: z.string().min(1),
  turnIds: z.array(z.string().uuid()).min(1),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  audioReferenceId: z.string().uuid(),
  candidates: z.array(simpleCandidateSchema),
});
export type SimpleFinding = z.infer<typeof simpleFindingSchema>;
export type SimpleDetection = z.infer<typeof simpleDetectionSchema>;
export type SimpleAudioDetection = z.infer<typeof simpleAudioDetectionSchema>;
export type SimpleCandidate = z.infer<typeof simpleCandidateSchema>;
export type SimpleAdjudication = z.infer<typeof simpleAdjudicationSchema>;

/** Validate retained source links on historical findings; new opportunities have no per-candidate links. */
export function validateSimpleAdjudication(
  result: { findings: Array<z.infer<typeof storedDecisionSchema>> },
  candidates: readonly SimpleCandidate[],
): void {
  const expected = new Set(candidates.map(({ id }) => id));
  const seen = new Set<string>();
  for (const finding of result.findings) {
    for (const id of finding.candidateIds) {
      if (!expected.has(id) || seen.has(id)) {
        throw new Error(
          'Adjudicator returned an unknown or duplicate candidate reference',
        );
      }
      seen.add(id);
    }
  }
  if (seen.size !== expected.size) {
    throw new Error('Adjudicator omitted candidate decisions');
  }
}
