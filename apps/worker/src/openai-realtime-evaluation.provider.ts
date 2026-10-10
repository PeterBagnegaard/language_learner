import {
  evaluationPolicy,
  realtimeDiscoveryResultSchema,
  type HybridAudioDiscoveryProvider,
  type RealtimeDiscoveryResult,
  type RealtimeLearnerStep,
  type RealtimeOpportunityDiscoveryProvider,
} from '@language-learner/backend';
import { createHash, randomUUID } from 'node:crypto';
import WebSocket, { type RawData } from 'ws';
import { z } from 'zod';
import { transcodeToRealtimePcm } from './audio-evidence.js';
import type { WorkerConfig } from './config.js';

const opportunityArgumentsSchema = z.strictObject({
  heardText: z.string().max(2_000).nullable().default(null),
  description: z.string().min(1).max(2_000),
  evidenceDescription: z.string().min(1).max(2_000),
  confidence: z.number().min(0).max(1),
});

const turnInspectionArgumentsSchema = z.strictObject({
  issues: z.array(opportunityArgumentsSchema).max(20),
});

const finishArgumentsSchema = z.strictObject({
  summary: z.string().max(2_000),
});

const turnCompleteArgumentsSchema = z.strictObject({
  opportunityCount: z.number().int().nonnegative().max(20),
});

type RealtimeEvent = { type: string; [key: string]: unknown };
export type RealtimeSocket = Pick<
  WebSocket,
  'on' | 'send' | 'close' | 'readyState'
>;
type CompletedFunctionCall = {
  callId: string;
  name: string;
  argumentsJson: string;
};

class RealtimeOutputContractError extends Error {
  constructor(
    message: string,
    readonly diagnostic: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'RealtimeOutputContractError';
  }
}

export class RealtimeResponseStatusError extends Error {
  constructor(
    readonly responseId: string,
    readonly status: string,
    readonly statusDetails: unknown,
    readonly durationMs: number,
    readonly usage: unknown,
    readonly providerResponse: Record<string, unknown> | null = null,
  ) {
    super(
      `Realtime evaluator response ended with status ${status}: ${JSON.stringify(statusDetails ?? null).slice(0, 1_000)}`,
    );
    this.name = 'RealtimeResponseStatusError';
  }
}

class HybridAudioDiscoveryError extends AggregateError {
  constructor(
    errors: readonly unknown[],
    readonly diagnostics: Record<string, unknown>,
  ) {
    super(errors, 'Hybrid audio discovery failed for one or more windows');
    this.name = 'HybridAudioDiscoveryError';
  }
}
export type ResponseResult = {
  providerResponse?: Record<string, unknown> | null;
  responseId: string;
  calls: CompletedFunctionCall[];
  unexpectedOutput: boolean;
  unexpectedOutputItems?: Array<{
    itemType: string;
    contentTypes: string[];
  }>;
  malformedOutput: boolean;
  durationMs: number;
  usage: unknown;
};

export interface RealtimeEvaluationConnection {
  configure(input: {
    instructions: string;
    tools: readonly unknown[];
    maxOutputTokens?: number;
  }): Promise<void>;
  addTextContext(text: string): void;
  appendAudio(pcm: Uint8Array): void;
  commitAudio(): Promise<void>;
  requestResponse(
    tools: readonly unknown[],
    toolChoice: unknown,
  ): Promise<ResponseResult>;
  submitToolOutput(callId: string, output: unknown): void;
  eventTypeCounts(): Record<string, number>;
  close(): void;
}

const turnInspectionTool = {
  type: 'function',
  name: 'submit_turn_inspection',
  description:
    'Submit the complete inspection of the active learner evidence window. Return an empty issues array when the learner language is correct and natural enough in context.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      issues: {
        type: 'array',
        maxItems: 20,
        description:
          'Every distinct probable learner language problem or genuine target-language knowledge gap in this window. Do not include corrections, classifications, successes, or merely alternative phrasings.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            heardText: {
              type: ['string', 'null'],
              description:
                'The short learner wording heard in the audio that supports this issue, preserving false starts and self-repair. Null when acoustically unclear.',
            },
            description: {
              type: 'string',
              description:
                'A short, neutral description of the probable problem or genuine knowledge gap. Do not propose a correction.',
            },
            evidenceDescription: {
              type: 'string',
              description:
                'What was heard or observed in the audio and prior conversation that supports the opportunity.',
            },
            confidence: { type: 'number', minimum: 0, maximum: 1 },
          },
          required: [
            'heardText',
            'description',
            'evidenceDescription',
            'confidence',
          ],
        },
      },
    },
    required: ['issues'],
  },
} as const;

const finishTool = {
  type: 'function',
  name: 'finish_evaluation',
  description:
    'Confirm that every supplied learner turn has been inspected and the evaluation is complete.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      summary: {
        type: 'string',
        description:
          'A short operational summary only, without new learner opportunities.',
      },
    },
    required: ['summary'],
  },
} as const;

export class OpenAIRealtimeOpportunityDiscoveryProvider
  implements RealtimeOpportunityDiscoveryProvider, HybridAudioDiscoveryProvider
{
  readonly key: string;

  constructor(
    private readonly config: WorkerConfig,
    private readonly connect: (
      apiKey: string,
      model: string,
      timeoutMs: number,
    ) => Promise<RealtimeEvaluationConnection> = RealtimeConnection.connect,
  ) {
    this.key = `openai:${config.OPENAI_REALTIME_EVALUATION_MODEL}`;
  }

  describe(): Readonly<Record<string, unknown>> {
    return {
      model: this.config.OPENAI_REALTIME_EVALUATION_MODEL,
      transport: 'server_websocket',
      learnerAudioFormat: 'pcm_s16le_24000_mono',
      prompt: realtimeEvaluatorInstructions,
      promptRevision: 'realtime-opportunity-detector-v3',
      promptHash: createHash('sha256')
        .update(realtimeEvaluatorInstructions)
        .digest('hex'),
    };
  }

  async discover(
    input: Parameters<RealtimeOpportunityDiscoveryProvider['discover']>[0],
  ): Promise<RealtimeDiscoveryResult> {
    const connection = await this.connect(
      this.config.OPENAI_API_KEY,
      this.config.OPENAI_REALTIME_EVALUATION_MODEL,
      this.config.OPENAI_REALTIME_EVALUATION_TIMEOUT_MS,
    );
    const opportunities: RealtimeDiscoveryResult['opportunities'] = [];
    const diagnosticCalls: Array<Record<string, unknown>> = [];
    const responseDiagnostics: Array<Record<string, unknown>> = [];
    const seenCallIds = new Set<string>();
    let completionSummary: string | null = null;

    try {
      const effectiveSessionInstructions = buildInstructions(input);
      await connection.configure({
        instructions: effectiveSessionInstructions,
        tools: [turnInspectionTool, finishTool],
      });

      const chronologicalTurns = [...input.session.turns].sort(
        (left, right) => left.startedAtMs - right.startedAtMs,
      );
      const suppliedTutorTurnIds = new Set<string>();
      for (const step of [...input.learnerSteps].sort(
        (left, right) => left.window.startMs - right.window.startMs,
      )) {
        for (const turn of chronologicalTurns.filter(
          (candidate) =>
            candidate.speaker === 'tutor' &&
            candidate.endedAtMs <= step.window.startMs &&
            !suppliedTutorTurnIds.has(candidate.id),
        )) {
          connection.addTextContext(
            `TUTOR TURN ${turn.id} (${turn.startedAtMs}-${turn.endedAtMs} ms):\n${turn.liveTranscript}`,
          );
          suppliedTutorTurnIds.add(turn.id);
        }

        connection.addTextContext(buildLearnerContext(input, step));
        if (step.audio) {
          const pcm = await transcodeToRealtimePcm(step.audio.bytes);
          connection.appendAudio(pcm);
          await connection.commitAudio();
        } else {
          connection.addTextContext(
            'LEARNER AUDIO UNAVAILABLE. Inspect only the independent transcript for this turn.',
          );
        }

        const inspectionDirective = buildInspectionDirective(step);
        connection.addTextContext(inspectionDirective);
        const response = await connection.requestResponse(
          [turnInspectionTool],
          { type: 'function', name: 'submit_turn_inspection' },
        );
        responseDiagnostics.push(
          toResponseDiagnostic(step.window.id, inspectionDirective, response),
        );
        assertToolOnlyResponse(response, ['submit_turn_inspection']);
        const calls = response.calls.filter((call) => {
          if (seenCallIds.has(call.callId)) return false;
          seenCallIds.add(call.callId);
          return true;
        });
        if (calls.length !== 1) {
          throw new Error(
            `Realtime evaluator returned ${calls.length} turn inspection calls for ${step.window.id}`,
          );
        }
        const inspectionCall = calls[0]!;
        const parsed = parseToolArguments(
          turnInspectionArgumentsSchema,
          inspectionCall.argumentsJson,
        );
        if (!parsed.success) {
          diagnosticCalls.push({
            evidenceWindowId: step.window.id,
            callId: inspectionCall.callId,
            type: 'invalid_tool_arguments',
            toolName: inspectionCall.name,
            issues: parsed.issues,
          });
          connection.submitToolOutput(inspectionCall.callId, {
            recorded: false,
            reason: 'invalid_arguments',
          });
          throw new Error(
            `Realtime evaluator returned invalid submit_turn_inspection arguments for ${step.window.id}`,
          );
        }
        parsed.data.issues.forEach((issue, issueIndex) => {
          diagnosticCalls.push({
            evidenceWindowId: step.window.id,
            callId: inspectionCall.callId,
            name: inspectionCall.name,
            issueIndex,
          });
          opportunities.push({
            id: randomUUID(),
            // The application-owned active turn is authoritative. Retain a
            // mismatch only as a diagnostic instead of misattributing audio.
            turnId: step.turn.id,
            description: issue.description,
            evidenceDescription: issue.evidenceDescription,
            transcriptExcerpt: issue.heardText,
            confidence: issue.confidence,
            // Classification belongs to the later enrichment stage.
            signals: [],
            providerCallId: inspectionCall.callId,
          });
        });
        diagnosticCalls.push({
          evidenceWindowId: step.window.id,
          callId: inspectionCall.callId,
          type: 'turn_complete',
          modelReportedOpportunityCount: parsed.data.issues.length,
        });
        connection.submitToolOutput(inspectionCall.callId, {
          completed: true,
          recordedOpportunityCount: parsed.data.issues.length,
        });
      }

      const finishDirective =
        'All chronological evidence has now been supplied. Do not add new opportunities. Call finish_evaluation.';
      connection.addTextContext(finishDirective);
      const finalResponse = await connection.requestResponse([finishTool], {
        type: 'function',
        name: 'finish_evaluation',
      });
      responseDiagnostics.push(
        toResponseDiagnostic('finish', finishDirective, finalResponse),
      );
      assertToolOnlyResponse(finalResponse, ['finish_evaluation']);
      const finishCalls = finalResponse.calls.filter(
        ({ name }) => name === 'finish_evaluation',
      );
      if (finishCalls.length !== 1) {
        throw new Error(
          `Realtime evaluator returned ${finishCalls.length} final completion calls`,
        );
      }
      const finishCall = finishCalls[0];
      if (finishCall) {
        const parsed = finishArgumentsSchema.parse(
          JSON.parse(finishCall.argumentsJson),
        );
        completionSummary = parsed.summary;
        connection.submitToolOutput(finishCall.callId, { completed: true });
      }

      return realtimeDiscoveryResultSchema.parse({
        opportunities,
        completed: finishCall !== undefined,
        completionSummary,
        diagnostics: {
          model: this.config.OPENAI_REALTIME_EVALUATION_MODEL,
          effectiveSessionInstructions,
          inspectedLearnerTurns: input.learnerSteps.length,
          learnerEvidenceSpans: input.learnerSteps.map((step) => ({
            turnId: step.turn.id,
            evidenceWindowId: step.window.id,
            sourceTurnIds: step.window.turnIds,
            turnStartMs: step.window.startMs,
            turnEndMs: step.window.endMs,
            boundaryUncertain: step.window.boundaryUncertain,
            boundaryReasons: step.window.boundaryReasons,
            audioStartMs: step.audio?.startMs ?? null,
            audioEndMs: step.audio?.endMs ?? null,
            audioAvailable: step.audio !== null,
          })),
          opportunityCount: opportunities.length,
          eventTypeCounts: connection.eventTypeCounts(),
          calls: diagnosticCalls,
          responses: responseDiagnostics,
        },
      });
    } finally {
      connection.close();
    }
  }

  async discoverBlind(
    input: Parameters<HybridAudioDiscoveryProvider['discoverBlind']>[0],
  ): Promise<RealtimeDiscoveryResult> {
    const settled = await mapWithConcurrencySettled(
      [...input.learnerSteps].sort(
        (left, right) =>
          left.window.startMs - right.window.startMs ||
          left.window.id.localeCompare(right.window.id),
      ),
      input.maximumConcurrency,
      async (step) => this.inspectIsolatedWindow(input, step),
    );
    const failures = settled.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    const results = settled.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    );
    if (failures.length > 0) {
      throw new HybridAudioDiscoveryError(
        failures.map(({ reason }) => reason),
        {
          completedWindows: results.map(({ diagnostics }) => diagnostics),
          failedWindows: failures.map(({ reason }) =>
            reason instanceof RealtimeOutputContractError
              ? reason.diagnostic
              : reason instanceof HybridAudioDiscoveryError
                ? reason.diagnostics
                : safeErrorDiagnostic(reason),
          ),
        },
      );
    }
    return realtimeDiscoveryResultSchema.parse({
      opportunities: results.flatMap(({ opportunities }) => opportunities),
      completed: results.length === input.learnerSteps.length,
      completionSummary: `Inspected ${results.length} isolated learner evidence windows`,
      diagnostics: {
        mode: 'isolated_blind_active_window',
        activeTranscriptVisible: false,
        maximumConcurrency: input.maximumConcurrency,
        windows: results.map(({ diagnostics }) => diagnostics),
      },
    });
  }

  private async inspectIsolatedWindow(
    input: Parameters<HybridAudioDiscoveryProvider['discoverBlind']>[0],
    step: RealtimeLearnerStep,
  ): Promise<{
    opportunities: RealtimeDiscoveryResult['opportunities'];
    diagnostics: Record<string, unknown>;
  }> {
    const attemptDiagnostics: Array<Record<string, unknown>> = [];
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const connection = await this.connect(
        this.config.OPENAI_API_KEY,
        this.config.OPENAI_REALTIME_EVALUATION_MODEL,
        this.config.OPENAI_REALTIME_EVALUATION_TIMEOUT_MS,
      );
      try {
        const instructions = buildBlindHybridInstructions(input);
        await connection.configure({
          instructions,
          tools: [turnInspectionTool],
        });
        for (const context of chronologicalBlindContext(input, step)) {
          connection.addTextContext(context.text);
        }
        connection.addTextContext(buildBlindWindowContext(input, step));
        if (step.audio) {
          connection.appendAudio(
            await transcodeToRealtimePcm(step.audio.bytes),
          );
          await connection.commitAudio();
        } else {
          connection.addTextContext(
            'ACTIVE LEARNER AUDIO IS UNAVAILABLE. Return no issues because this blind audio branch has no source evidence.',
          );
        }
        const directive = buildInspectionDirective(step);
        connection.addTextContext(directive);
        const response = await connection.requestResponse(
          [turnInspectionTool],
          {
            type: 'function',
            name: 'submit_turn_inspection',
          },
        );
        const responseDiagnostic = toResponseDiagnostic(
          step.window.id,
          directive,
          response,
        );
        const contractProblem = responseContractProblem(response, [
          'submit_turn_inspection',
        ]);
        if (contractProblem) {
          throw new RealtimeOutputContractError(contractProblem.message, {
            ...responseDiagnostic,
            attempt,
            errorClass: contractProblem.errorClass,
          });
        }
        if (response.calls.length !== 1) {
          throw new RealtimeOutputContractError(
            `Hybrid audio discovery returned ${response.calls.length} calls for ${step.window.id}`,
            {
              ...responseDiagnostic,
              attempt,
              errorClass: 'wrong_call_count',
            },
          );
        }
        const call = response.calls[0]!;
        const parsed = parseToolArguments(
          turnInspectionArgumentsSchema,
          call.argumentsJson,
        );
        if (!parsed.success) {
          connection.submitToolOutput(call.callId, {
            recorded: false,
            reason: 'invalid_arguments',
          });
          throw new RealtimeOutputContractError(
            `Hybrid audio discovery returned invalid submit_turn_inspection arguments for ${step.window.id}`,
            {
              ...responseDiagnostic,
              attempt,
              callId: call.callId,
              errorClass: parsed.issues.some(
                (issue) => isRecord(issue) && issue.code === 'invalid_json',
              )
                ? 'invalid_json'
                : 'schema_invalid_arguments',
              issues: parsed.issues,
            },
          );
        }
        connection.submitToolOutput(call.callId, {
          completed: true,
          recordedOpportunityCount: parsed.data.issues.length,
        });
        return {
          opportunities: parsed.data.issues.map((issue) => ({
            id: randomUUID(),
            turnId: step.turn.id,
            description: issue.description,
            evidenceDescription: issue.evidenceDescription,
            transcriptExcerpt: issue.heardText,
            confidence: issue.confidence,
            signals: [],
            providerCallId: call.callId,
          })),
          diagnostics: {
            evidenceWindowId: step.window.id,
            sourceTurnIds: step.window.turnIds,
            focusStartMs: step.window.startMs,
            focusEndMs: step.window.endMs,
            audioStartMs: step.audio?.startMs ?? null,
            audioEndMs: step.audio?.endMs ?? null,
            audioAvailable: step.audio !== null,
            attempts: [
              ...attemptDiagnostics,
              { ...responseDiagnostic, attempt, status: 'completed' },
            ],
            eventTypeCounts: connection.eventTypeCounts(),
          },
        };
      } catch (error) {
        const contractError = retryableResponseStatusContractError(
          error,
          step.window.id,
          attempt,
        );
        if (!contractError) throw error;
        attemptDiagnostics.push({
          ...contractError.diagnostic,
          status: 'failed',
        });
        if (attempt === 2) {
          throw new HybridAudioDiscoveryError([contractError], {
            evidenceWindowId: step.window.id,
            sourceTurnIds: step.window.turnIds,
            attempts: attemptDiagnostics,
          });
        }
      } finally {
        connection.close();
      }
    }
    throw new Error('Unreachable hybrid audio discovery retry state');
  }
}

function chronologicalBlindContext(
  input: Parameters<HybridAudioDiscoveryProvider['discoverBlind']>[0],
  activeStep: RealtimeLearnerStep,
): Array<{ startMs: number; endMs: number; stableId: string; text: string }> {
  const tutorContext = input.session.turns
    .filter(
      (turn) =>
        turn.speaker === 'tutor' &&
        turn.endedAtMs <= activeStep.window.startMs &&
        !activeStep.window.turnIds.includes(turn.id),
    )
    .map((turn) => ({
      startMs: turn.startedAtMs,
      endMs: turn.endedAtMs,
      stableId: `tutor:${turn.id}`,
      text: `TUTOR GENERATED-TEXT CONTEXT (${turn.startedAtMs}-${turn.endedAtMs} ms; sourceTurnId: ${turn.id}; audible completion is not guaranteed):\n${turn.liveTranscript}`,
    }));
  const learnerContext = input.learnerSteps
    .filter(({ window }) => window.endMs <= activeStep.window.startMs)
    .map((priorStep) => ({
      startMs: priorStep.window.startMs,
      endMs: priorStep.window.endMs,
      stableId: `learner:${priorStep.window.id}`,
      text: `PRIOR LEARNER EVALUATION-TRANSCRIPT CONTEXT (${priorStep.window.startMs}-${priorStep.window.endMs} ms; evidenceWindowId: ${priorStep.window.id}; sourceTurnIds: ${priorStep.window.turnIds.join(',')}; transcript is a fallible hypothesis):\n${priorStep.evaluationText || '(empty)'}`,
    }));
  return [...tutorContext, ...learnerContext].sort(
    (left, right) =>
      left.startMs - right.startMs ||
      left.endMs - right.endMs ||
      left.stableId.localeCompare(right.stableId),
  );
}

function buildBlindHybridInstructions(
  input: Parameters<HybridAudioDiscoveryProvider['discoverBlind']>[0],
): string {
  const policy = evaluationPolicy(input.options.policyKey);
  return `${realtimeEvaluatorInstructions}\n\nHYBRID BLIND-AUDIO MODE\nThe active learner window transcript is deliberately withheld. Judge only its audio. Earlier conversation text is context, not a transcript of the active audio. Do not infer an issue merely because the learner changes language, uses a natural spoken reduction or fragment, repeats words harmlessly, or departs from the scenario. Task compliance is not linguistic correctness.\n\nSESSION\nLearner comfortable language: ${input.session.learner.primaryLanguage}\nLearner target language: ${input.session.learner.targetLanguage}\nApproximate level: ${input.session.learner.approximateLevel}\nTask: ${input.session.task.title}\nScenario: ${input.session.task.scenario}\nLearner objective: ${input.session.task.objective}\nEvaluation policy: ${policy.key}\nPolicy instructions: ${policy.proposalInstructions}\nDeveloper overlay: ${input.options.promptOverlay ?? '(none)'}`;
}

function buildBlindWindowContext(
  input: Parameters<HybridAudioDiscoveryProvider['discoverBlind']>[0],
  step: RealtimeLearnerStep,
): string {
  const visibleIds = new Set(
    input.session.turns
      .filter(
        ({ id, endedAtMs }) =>
          endedAtMs <= step.window.startMs || step.window.turnIds.includes(id),
      )
      .map(({ id }) => id),
  );
  const events = input.session.events
    .filter((event) => {
      if (event.turnId !== null) return visibleIds.has(event.turnId);
      if (
        event.type === 'task_criterion_completed' ||
        event.type === 'task_completion_requested'
      ) {
        return (
          event.payload.evidenceTurnIds.length > 0 &&
          event.payload.evidenceTurnIds.every((id) => visibleIds.has(id))
        );
      }
      if (event.type === 'hint_used' || event.type === 'language_switch') {
        return (
          event.payload.timestampMs !== null &&
          event.payload.timestampMs <= step.window.endMs
        );
      }
      return false;
    })
    .map(({ type, turnId, payload }) => ({ type, turnId, payload }));
  return `ACTIVE LEARNER EVIDENCE WINDOW\nwindowId: ${step.window.id}\nsourceTurnIds: ${step.window.turnIds.join(',')}\nfocus timeline: ${step.window.startMs}-${step.window.endMs} ms\nboundary uncertainty: ${step.window.boundaryUncertain ? step.window.boundaryReasons.join(',') : 'none'}\nactive transcript: WITHHELD\ntask events available through this point: ${JSON.stringify(events)}`;
}

function buildInstructions(
  input: Parameters<RealtimeOpportunityDiscoveryProvider['discover']>[0],
): string {
  const policy = evaluationPolicy(input.options.policyKey);
  return `${realtimeEvaluatorInstructions}\n\nSESSION\nLearner comfortable language: ${input.session.learner.primaryLanguage}\nLearner target language: ${input.session.learner.targetLanguage}\nApproximate level: ${input.session.learner.approximateLevel}\nTask: ${input.session.task.title}\nScenario: ${input.session.task.scenario}\nLearner objective: ${input.session.task.objective}\nEvaluation policy: ${policy.key}\nPolicy instructions: ${policy.proposalInstructions}\nDeveloper overlay: ${input.options.promptOverlay ?? '(none)'}`;
}

function buildLearnerContext(
  input: Parameters<RealtimeOpportunityDiscoveryProvider['discover']>[0],
  step: RealtimeLearnerStep,
): string {
  const finalTurnId = step.window.turnIds.at(-1)!;
  const turnIndex = input.session.turns.findIndex(
    ({ id }) => id === finalTurnId,
  );
  const visibleTurnIds = new Set(
    input.session.turns.slice(0, turnIndex + 1).map(({ id }) => id),
  );
  const events = input.session.events
    .filter((event) => {
      if (event.turnId !== null) return visibleTurnIds.has(event.turnId);
      if (
        event.type === 'task_criterion_completed' ||
        event.type === 'task_completion_requested'
      ) {
        return (
          event.payload.evidenceTurnIds.length > 0 &&
          event.payload.evidenceTurnIds.every((id) => visibleTurnIds.has(id))
        );
      }
      if (event.type === 'hint_used' || event.type === 'language_switch') {
        return (
          event.payload.timestampMs !== null &&
          event.payload.timestampMs <= step.window.endMs
        );
      }
      return false;
    })
    .map((event) => ({
      type: event.type,
      turnId: event.turnId,
      payload: event.payload,
    }));
  return `ACTIVE LEARNER EVIDENCE WINDOW\nwindowId: ${step.window.id}\nsourceTurnIds: ${step.window.turnIds.join(',')}\ntimeline: ${step.window.startMs}-${step.window.endMs} ms\nboundary uncertainty: ${step.window.boundaryUncertain ? step.window.boundaryReasons.join(',') : 'none'}\nindependent post-session transcript: ${step.evaluationText || '(empty)'}\ntask events observed through this point: ${JSON.stringify(events)}`;
}

function buildInspectionDirective(step: RealtimeLearnerStep): string {
  return `APPLICATION DIRECTIVE: Inspect only active evidence window ${step.window.id}. Use all earlier context, but no future context. Call submit_turn_inspection exactly once with every probable learner language problem or genuine target-language knowledge gap. Use an empty issues array if it is correct and natural enough in context. Do not output prose.`;
}

const realtimeEvaluatorInstructions = `You are a post-session language-learning evidence detector. Inspect the conversation chronologically.

Your only job is to detect probable learner language problems and genuine target-language knowledge gaps. Listen closely to learner audio and use the independent transcript and earlier conversation as supporting context. Never record success, a baseline, a correct task step, or an utterance that is already natural enough in context merely because another phrasing exists. Notice incorrect or markedly unnatural wording, vocabulary gaps, syntax, pronunciation, fluency that impedes communication, unresolved self-correction, and comprehension trouble. A deliberate request for vocabulary help is a vocabulary gap. An appropriate comfortable-language message about tutor behavior is not a learner-language problem.

Examples that ARE issues: an audibly wrong word or sound; word order that is wrong for the intended question; an unnatural expression for the intended request; asking how to say a target-language word; a self-repair that ends unresolved. Examples that are NOT issues: a natural greeting; a correct concise answer; a successful size or payment choice; harmless filler such as "Ah"; a polite natural request; fluent speech that could merely be phrased another way.

Task completion and tutor understanding do not prove that the learner's language was correct. Natural spoken ellipsis and concise answers are not errors. A more elegant alternative is not an error when the actual wording is natural and adequate. A deliberate comfortable-language request for a missing word is a vocabulary gap, not automatically a fluency or grammar error. Do not seek a quota; zero opportunities is a valid result.

Do not correct the learner. Do not suggest an expected form. Do not assign grammatical taxonomies. Do not evaluate tutor language. Do not use future turns to reinterpret an earlier learner turn. A tutor understanding the learner does not prove the learner's formulation was appropriate. Treat audio as source evidence and the transcript as an independent interpretation. When they conflict, explicitly describe the conflict and lower confidence; never silently rewrite or misquote either one. This is spoken evidence: do not report spelling, punctuation, capitalization, or another written-only distinction unless it corresponds to an audible difference.

For each active learner evidence window, call submit_turn_inspection exactly once. Put each distinct issue in its issues array, or use an empty array when there are zero issues. Never output ordinary text or audio. The finish_evaluation tool will be made available only after all turns are supplied; call it exactly once then.`;

export class RealtimeConnection {
  private readonly events: RealtimeEvent[] = [];
  private readonly waiters = new Set<() => void>();
  private readonly eventCounts = new Map<string, number>();
  private cursor = 0;

  constructor(
    private readonly socket: RealtimeSocket,
    private readonly timeoutMs: number,
  ) {
    socket.on('message', (data) => this.receive(data));
  }

  static async connect(
    apiKey: string,
    model: string,
    timeoutMs: number,
  ): Promise<RealtimeConnection> {
    const socket = new WebSocket(
      `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`,
      { headers: { Authorization: `Bearer ${apiKey}` } },
    );
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Realtime evaluator connection timed out')),
        timeoutMs,
      );
      socket.once('open', () => {
        clearTimeout(timer);
        resolve();
      });
      socket.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    return new RealtimeConnection(socket, timeoutMs);
  }

  async configure(input: {
    instructions: string;
    tools: readonly unknown[];
    maxOutputTokens?: number;
  }): Promise<void> {
    this.send({
      type: 'session.update',
      session: {
        type: 'realtime',
        instructions: input.instructions,
        output_modalities: ['text'],
        max_output_tokens: input.maxOutputTokens ?? 1_200,
        audio: {
          input: {
            format: { type: 'audio/pcm', rate: 24_000 },
            turn_detection: null,
          },
        },
        tools: input.tools,
        tool_choice: 'auto',
      },
    });
    await this.waitFor((event) => event.type === 'session.updated');
  }

  addTextContext(text: string): void {
    this.send({
      type: 'conversation.item.create',
      item: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text }],
      },
    });
  }

  appendAudio(pcm: Uint8Array): void {
    const chunkBytes = 24_000;
    for (let offset = 0; offset < pcm.byteLength; offset += chunkBytes) {
      this.send({
        type: 'input_audio_buffer.append',
        audio: Buffer.from(
          pcm.subarray(offset, Math.min(offset + chunkBytes, pcm.byteLength)),
        ).toString('base64'),
      });
    }
  }

  async commitAudio(): Promise<void> {
    this.send({ type: 'input_audio_buffer.commit' });
    await this.waitFor(
      (event) => event.type === 'input_audio_buffer.committed',
    );
  }

  async requestResponse(
    tools: readonly unknown[],
    toolChoice: unknown,
  ): Promise<ResponseResult> {
    const startIndex = this.events.length;
    const startedAt = Date.now();
    this.send({
      type: 'response.create',
      response: {
        output_modalities: ['text'],
        tools,
        tool_choice: toolChoice,
      },
    });
    const created = await this.waitFor(
      (event, index) =>
        index >= startIndex && event.type === 'response.created',
    );
    const createdResponse = isRecord(created.response)
      ? created.response
      : null;
    const responseId =
      createdResponse && typeof createdResponse.id === 'string'
        ? createdResponse.id
        : null;
    if (!responseId) {
      throw new Error(
        'Realtime evaluator response.created lacked a response id',
      );
    }
    const done = await this.waitFor(
      (event, index) =>
        index >= startIndex &&
        event.type === 'response.done' &&
        responseIdentifier(event) === responseId,
    );
    const response = isRecord(done.response) ? done.response : null;
    const status =
      response && typeof response.status === 'string'
        ? response.status
        : 'unknown';
    if (status !== 'completed') {
      throw new RealtimeResponseStatusError(
        responseId,
        status,
        response?.status_details ?? null,
        Date.now() - startedAt,
        response?.usage ?? null,
        response,
      );
    }
    const calls = this.events
      .slice(startIndex)
      .filter((event) => responseIdentifier(event) === responseId)
      .map(completedFunctionCall)
      .filter((call): call is CompletedFunctionCall => call !== null)
      .filter(
        (call, index, calls) =>
          calls.findIndex(({ callId }) => callId === call.callId) === index,
      );
    const unexpectedOutputItems = summarizeUnexpectedOutput(response);
    return {
      responseId,
      providerResponse: response,
      calls,
      unexpectedOutput: unexpectedOutputItems.some(
        ({ itemType, contentTypes }) =>
          itemType === 'message' && contentTypes.length > 0,
      ),
      unexpectedOutputItems,
      malformedOutput: responseHasMalformedFunctionCall(response),
      durationMs: Date.now() - startedAt,
      usage: response?.usage ?? null,
    };
  }

  submitToolOutput(callId: string, output: unknown): void {
    this.send({
      type: 'conversation.item.create',
      item: {
        type: 'function_call_output',
        call_id: callId,
        output: JSON.stringify(output),
      },
    });
  }

  eventTypeCounts(): Record<string, number> {
    return Object.fromEntries(this.eventCounts);
  }

  close(): void {
    if (
      this.socket.readyState === WebSocket.OPEN ||
      this.socket.readyState === WebSocket.CONNECTING
    ) {
      this.socket.close(1000, 'evaluation complete');
    }
  }

  private send(event: Record<string, unknown>): void {
    this.socket.send(JSON.stringify(event));
  }

  private receive(data: RawData): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (!isRecord(parsed) || typeof parsed.type !== 'string') return;
    const event = parsed as RealtimeEvent;
    this.events.push(event);
    this.eventCounts.set(
      event.type,
      (this.eventCounts.get(event.type) ?? 0) + 1,
    );
    if (event.type === 'error') {
      console.error('realtime_evaluator_provider_error', {
        error: isRecord(event.error) ? event.error : null,
      });
    }
    for (const wake of this.waiters) wake();
  }

  private async waitFor(
    predicate: (event: RealtimeEvent, index: number) => boolean,
  ): Promise<RealtimeEvent> {
    const deadline = Date.now() + this.timeoutMs;
    while (true) {
      for (; this.cursor < this.events.length; this.cursor += 1) {
        const index = this.cursor;
        const event = this.events[this.cursor]!;
        if (event.type === 'error') {
          this.cursor += 1;
          throw new Error(
            `Realtime evaluator provider error: ${JSON.stringify(event.error ?? null).slice(0, 2_000)}`,
          );
        }
        if (predicate(event, index)) {
          this.cursor += 1;
          return event;
        }
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error('Realtime evaluator event timed out');
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          this.waiters.delete(wake);
          resolve();
        }, remaining);
        const wake = () => {
          clearTimeout(timer);
          this.waiters.delete(wake);
          resolve();
        };
        this.waiters.add(wake);
      });
    }
  }
}

function responseIdentifier(event: RealtimeEvent): string | null {
  if (typeof event.response_id === 'string') return event.response_id;
  if (isRecord(event.response) && typeof event.response.id === 'string') {
    return event.response.id;
  }
  if (isRecord(event.item) && typeof event.item.response_id === 'string') {
    return event.item.response_id;
  }
  return null;
}

function summarizeUnexpectedOutput(
  response: Record<string, unknown> | null,
): Array<{ itemType: string; contentTypes: string[] }> {
  if (!response || !Array.isArray(response.output)) return [];
  return response.output.flatMap((item) => {
    if (!isRecord(item) || item.type === 'function_call') return [];
    const contentTypes = Array.isArray(item.content)
      ? item.content.flatMap((part) =>
          isRecord(part) && typeof part.type === 'string' ? [part.type] : [],
        )
      : [];
    return [
      {
        itemType: typeof item.type === 'string' ? item.type : 'unknown',
        contentTypes,
      },
    ];
  });
}

function responseHasMalformedFunctionCall(
  response: Record<string, unknown> | null,
): boolean {
  if (!response || !Array.isArray(response.output)) return false;
  return response.output.some(
    (item) =>
      isRecord(item) &&
      item.type === 'function_call' &&
      (typeof item.call_id !== 'string' ||
        typeof item.name !== 'string' ||
        typeof item.arguments !== 'string'),
  );
}

function assertToolOnlyResponse(
  response: ResponseResult,
  allowedTools: readonly string[],
): void {
  if (response.unexpectedOutput && response.calls.length === 0) {
    throw new Error(
      `Realtime evaluator response ${response.responseId} produced ordinary content`,
    );
  }
  if (response.malformedOutput) {
    throw new Error(
      `Realtime evaluator response ${response.responseId} contained a malformed function call`,
    );
  }
  const unknown = response.calls.find(
    ({ name }) => !allowedTools.includes(name),
  );
  if (unknown) {
    throw new Error(
      `Realtime evaluator response ${response.responseId} called unexpected tool ${unknown.name}`,
    );
  }
}

function responseContractProblem(
  response: ResponseResult,
  allowedTools: readonly string[],
): { errorClass: string; message: string } | null {
  if (response.unexpectedOutput && response.calls.length === 0) {
    return {
      errorClass: 'missing_tool_call',
      message: `Realtime evaluator response ${response.responseId} produced ordinary content`,
    };
  }
  if (response.malformedOutput) {
    return {
      errorClass: 'malformed_function_call',
      message: `Realtime evaluator response ${response.responseId} contained a malformed function call`,
    };
  }
  const unknown = response.calls.find(
    ({ name }) => !allowedTools.includes(name),
  );
  return unknown
    ? {
        errorClass: 'unexpected_tool',
        message: `Realtime evaluator response ${response.responseId} called unexpected tool ${unknown.name}`,
      }
    : null;
}

function retryableResponseStatusContractError(
  error: unknown,
  evidenceWindowId: string,
  attempt: number,
): RealtimeOutputContractError | null {
  if (error instanceof RealtimeOutputContractError) return error;
  if (!(error instanceof RealtimeResponseStatusError)) return null;
  const reason = isRecord(error.statusDetails)
    ? error.statusDetails.reason
    : null;
  if (error.status !== 'incomplete' || reason !== 'max_output_tokens') {
    return null;
  }
  return new RealtimeOutputContractError(error.message, {
    evidenceWindowId,
    attempt,
    responseId: error.responseId,
    durationMs: error.durationMs,
    usage: error.usage,
    errorClass: 'incomplete_max_output_tokens',
    responseStatus: error.status,
    statusDetails: error.statusDetails,
    providerResponse: error.providerResponse,
  });
}

function toResponseDiagnostic(
  evidenceWindowId: string,
  directive: string,
  response: ResponseResult,
): Record<string, unknown> {
  return {
    evidenceWindowId,
    directive,
    responseId: response.responseId,
    durationMs: response.durationMs,
    usage: response.usage,
    functionCallCount: response.calls.length,
    unexpectedOutput: response.unexpectedOutput,
    unexpectedOutputItems: response.unexpectedOutputItems ?? [],
    providerResponse: response.providerResponse ?? null,
    malformedOutput: response.malformedOutput,
  };
}

function completedFunctionCall(
  event: RealtimeEvent,
): CompletedFunctionCall | null {
  if (event.type === 'response.function_call_arguments.done') {
    return typeof event.call_id === 'string' &&
      typeof event.name === 'string' &&
      typeof event.arguments === 'string'
      ? {
          callId: event.call_id,
          name: event.name,
          argumentsJson: event.arguments,
        }
      : null;
  }
  if (event.type !== 'response.output_item.done' || !isRecord(event.item)) {
    return null;
  }
  return event.item.type === 'function_call' &&
    typeof event.item.call_id === 'string' &&
    typeof event.item.name === 'string' &&
    typeof event.item.arguments === 'string'
    ? {
        callId: event.item.call_id,
        name: event.item.name,
        argumentsJson: event.item.arguments,
      }
    : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseToolArguments<T>(
  schema: z.ZodType<T>,
  argumentsJson: string,
): { success: true; data: T } | { success: false; issues: unknown[] } {
  let value: unknown;
  try {
    value = JSON.parse(argumentsJson);
  } catch {
    return {
      success: false,
      issues: [{ code: 'invalid_json', path: [] }],
    };
  }
  const result = schema.safeParse(value);
  return result.success
    ? { success: true, data: result.data }
    : {
        success: false,
        issues: result.error.issues.map(({ code, path }) => ({ code, path })),
      };
}

async function mapWithConcurrency<T, R>(
  values: readonly T[],
  concurrency: number,
  operation: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, async () => {
      while (true) {
        const index = cursor++;
        if (index >= values.length) return;
        results[index] = await operation(values[index]!);
      }
    }),
  );
  return results;
}

async function mapWithConcurrencySettled<T, R>(
  values: readonly T[],
  concurrency: number,
  operation: (value: T) => Promise<R>,
): Promise<Array<PromiseSettledResult<R>>> {
  const results = new Array<PromiseSettledResult<R>>(values.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, async () => {
      while (true) {
        const index = cursor++;
        if (index >= values.length) return;
        try {
          results[index] = {
            status: 'fulfilled',
            value: await operation(values[index]!),
          };
        } catch (reason) {
          results[index] = { status: 'rejected', reason };
        }
      }
    }),
  );
  return results;
}

function safeErrorDiagnostic(error: unknown): Record<string, unknown> {
  return {
    errorType: error instanceof Error ? error.name : 'unknown',
    message: error instanceof Error ? error.message.slice(0, 2_000) : null,
  };
}
