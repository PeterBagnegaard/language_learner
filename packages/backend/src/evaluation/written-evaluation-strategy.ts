import type {
  SessionEvaluationInput,
  SessionEvaluationStrategy,
  EvaluationStrategyResult,
} from './evaluation.js';
import {
  evaluationRunOptionsSchema,
  type EvaluationRunOptions,
  type EvaluationTraceSink,
} from './evaluation-policy.js';
import {
  writtenAnalysisSchema,
  validateWrittenFindings,
  validateEvaluationMode,
} from './written-evaluation.js';
export type WrittenAnalysisInput = {
  learner: {
    primaryLanguage: string;
    targetLanguage: string;
    approximateLevel: string;
  };
  task: SessionEvaluationInput['task'];
  messages: Array<{
    turnId: string;
    speaker: 'learner' | 'tutor';
    text: string;
  }>;
};
export interface WrittenEvaluationProvider {
  describe(): Record<string, unknown>;
  analyze(
    input: WrittenAnalysisInput,
    record: (entry: Record<string, unknown>) => Promise<void>,
  ): Promise<unknown>;
}
export class WrittenTextEvaluationStrategy
  implements SessionEvaluationStrategy
{
  readonly key = 'written_text_v1';
  constructor(
    private readonly provider: WrittenEvaluationProvider,
    private readonly newId: () => string,
  ) {}
  describe() {
    return {
      strategyKey: this.key,
      revision: 1,
      measurementEligible: false,
      ...this.provider.describe(),
    };
  }
  async evaluate(
    input: SessionEvaluationInput,
    rawOptions?: EvaluationRunOptions,
    sink?: EvaluationTraceSink,
  ): Promise<EvaluationStrategyResult> {
    validateEvaluationMode(input.conversationMode, this.key);
    const options = evaluationRunOptionsSchema.parse(rawOptions ?? {});
    if (
      options.promptOverlay ||
      options.transcriptOverride ||
      options.simpleReplayArtifact ||
      options.hybridReplayArtifact
    )
      throw new Error(
        'Written evaluation uses original messages and fixed prompts',
      );
    if (
      input.turns.length > 200 ||
      input.turns.reduce((n, t) => n + t.liveTranscript.length, 0) > 60_000
    )
      throw new Error('Written evaluation context exceeds its limit');
    const transcript = {
      segments: input.turns.map((turn) => ({
        id: turn.id,
        turnId: turn.id,
        speaker: turn.speaker,
        startMs: turn.startedAtMs,
        endMs: turn.endedAtMs,
        text: turn.liveTranscript,
        confidence: null,
        source: 'written_text' as const,
        providerMetadata: { sequence: turn.sequence ?? null },
      })),
      providerMetadata: {
        source: 'written_text',
        inputScope: 'original_messages',
      },
    };
    await sink?.record({
      stage: 'evidence_preparation',
      status: 'completed',
      configuration: this.describe(),
      output: { transcript },
    });
    const context: WrittenAnalysisInput = {
      task: input.task,
      learner: {
        primaryLanguage: input.task.primaryLanguage,
        targetLanguage: input.task.targetLanguage,
        approximateLevel: input.learner.approximateLevel,
      },
      messages: input.turns.map((t) => ({
        turnId: t.id,
        speaker: t.speaker,
        text: t.liveTranscript,
      })),
    };
    const attempts: Record<string, unknown>[] = [];
    if (
      !context.messages.some((m) => m.speaker === 'learner' && m.text.trim())
    ) {
      await sink?.record({
        stage: 'text_discovery',
        status: 'skipped',
        configuration: this.describe(),
        output: { reason: 'no_learner_messages' },
      });
      return {
        transcript,
        proposals: [],
        audioVerifications: [],
        writtenFindings: [],
        providerMetadata: this.describe(),
      };
    }
    for (let attempt = 1; attempt <= 2; attempt++) {
      const started = Date.now();
      try {
        const raw = await this.provider.analyze(context, async (entry) => {
          attempts.push({ attempt, ...entry });
        });
        const result = writtenAnalysisSchema.parse(raw);
        validateWrittenFindings(result.findings, input.turns);
        const writtenFindings = result.findings.map((f) => ({
          id: this.newId(),
          ...f,
        }));
        attempts.push({
          attempt,
          status: 'completed',
          durationMs: Date.now() - started,
          parsed: result,
        });
        await sink?.record({
          stage: 'text_discovery',
          status: 'completed',
          configuration: this.describe(),
          output: { attempts },
        });
        return {
          transcript,
          proposals: [],
          audioVerifications: [],
          writtenFindings,
          providerMetadata: this.describe(),
        };
      } catch (error) {
        attempts.push({
          attempt,
          status: 'failed',
          durationMs: Date.now() - started,
          error:
            error instanceof Error
              ? error.message
              : 'Invalid written evaluation',
        });
        await sink?.record({
          stage: 'text_discovery',
          status: 'failed',
          configuration: this.describe(),
          output: { attempts },
        });
        if (attempt === 2) throw error;
      }
    }
    throw new Error('Written evaluation failed');
  }
}
