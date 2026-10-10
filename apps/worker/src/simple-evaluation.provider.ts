import {
  simpleDetectionSchema,
  transcriptContainsEvidence,
  simpleAudioDetectionSchema,
  simpleAdjudicationSchema,
  type SimpleContext,
  type SimpleEvaluationProvider,
  type SimpleRequestRecorder,
  type AudioEvidence,
} from '@language-learner/backend';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { transcodeToRealtimePcm } from './audio-evidence.js';
import {
  RealtimeConnection,
  RealtimeResponseStatusError,
  type RealtimeEvaluationConnection,
} from './openai-realtime-evaluation.provider.js';
import type { WorkerConfig } from './config.js';

export const simpleTextInstructions = `Find language errors ONLY in the input's transcript field. precedingTurns is context only: never report or quote errors from it. For each error, quote the exact words and briefly describe the problem and provide a suggested_correction. Only report errors in the learner's target language; ignore all other languages. Keep possible errors and explain any uncertainty. Return an empty error list if you find none.`;
function languageName(targetLanguage: string) {
  let language = targetLanguage;
  try {
    language =
      new Intl.DisplayNames(['en'], { type: 'language' }).of(targetLanguage) ??
      targetLanguage;
  } catch {
    /* Keep a language name or template placeholder as supplied. */
  }
  return language;
}
export const simpleAudioInstructions = (targetLanguage: string) => {
  return `Listen to the audio and report any language or pronunciation errors using note_errors, including a suggested_correction for each error.
ONLY note errors when the learner speaks ${languageName(targetLanguage)}, and pay special attention to mispronunciations.
Ignore capitalization, punctuation, and spelling errors because you only hear audio.
Don't write any text, only call the function`;
};

function providerSchema(schema: z.ZodType) {
  const { $schema: _dialect, ...definition } = z.toJSONSchema(schema);
  return definition;
}
export const simpleAdjudicationInstructions = (
  primaryLanguage: string,
  targetLanguage: string,
) => `Combine the transcript and audio evaluators' proposed errors into clear learning opportunities, merging duplicates.
Describe the errors and suggest corrections in clear simple language meant for the learner. Write explanations in ${languageName(primaryLanguage)}; keep corrected examples in ${languageName(targetLanguage)}.
Ignore errors outside ${languageName(targetLanguage)}, and don't invent new errors.
Mark each finding supported, uncertain, or not_an_error.
Keep possible errors as uncertain rather than omitting them.`;

class TranscriptEvidenceError extends Error {}

export class OpenAISimpleEvaluationProvider
  implements SimpleEvaluationProvider
{
  constructor(
    private readonly config: WorkerConfig,
    private readonly request: typeof fetch = fetch,
    private readonly connect: (
      key: string,
      model: string,
      timeout: number,
    ) => Promise<RealtimeEvaluationConnection> = RealtimeConnection.connect,
    private readonly transcode = transcodeToRealtimePcm,
  ) {}
  describe() {
    return {
      promptRevision: 'simple-errors-v10',
      audioMaxOutputTokens: 2_400,
      textModel: this.config.OPENAI_EVALUATION_MODEL,
      audioModel: this.config.OPENAI_REALTIME_EVALUATION_MODEL,
      adjudicationModel: this.config.OPENAI_HYBRID_ADJUDICATION_MODEL,
      prompts: {
        text: simpleTextInstructions,
        audio: simpleAudioInstructions('[targetLanguage]'),
        adjudicator: simpleAdjudicationInstructions(
          '[learner.primaryLanguage]',
          '[learner.targetLanguage]',
        ),
      },
    };
  }
  async detectText(
    context: SimpleContext & { transcript: string },
    record: SimpleRequestRecorder,
  ) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        return await this.textRequest(
          simpleTextInstructions,
          context,
          simpleDetectionSchema,
          this.config.OPENAI_EVALUATION_MODEL,
          (entry) => record({ ...entry, attempt }),
          (parsed) => {
            if (
              parsed.errors.some(
                (e) =>
                  !transcriptContainsEvidence(context.transcript, e.evidence),
              )
            )
              throw new TranscriptEvidenceError(
                'Transcript error evidence must quote the active transcript',
              );
          },
        );
      } catch (error) {
        if (!(error instanceof TranscriptEvidenceError) || attempt === 2)
          throw error;
      }
    }
    throw new Error('Transcript inspection did not complete');
  }
  adjudicate(
    context: Parameters<SimpleEvaluationProvider['adjudicate']>[0],
    record: SimpleRequestRecorder,
  ) {
    return this.textRequest(
      simpleAdjudicationInstructions(
        context.learner.primaryLanguage,
        context.learner.targetLanguage,
      ),
      context,
      simpleAdjudicationSchema,
      this.config.OPENAI_HYBRID_ADJUDICATION_MODEL,
      record,
    );
  }
  private async textRequest<T>(
    instructions: string,
    context: unknown,
    schema: z.ZodType<T>,
    model: string,
    record: SimpleRequestRecorder,
    validate?: (parsed: T) => void,
  ): Promise<T> {
    const requestBody = {
      model,
      store: false,
      reasoning: { effort: 'medium' },
      input: [
        { role: 'developer', content: instructions },
        { role: 'user', content: JSON.stringify(context) },
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'simple_evaluation',
          strict: true,
          schema: providerSchema(schema),
        },
      },
      max_output_tokens: 12000,
    };
    const startedAt = Date.now();
    let raw: unknown = null;
    try {
      const response = await this.request(
        'https://api.openai.com/v1/responses',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.config.OPENAI_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(120_000),
        },
      );
      raw = await response.json();
      if (!response.ok)
        throw new Error(`Text provider returned HTTP ${response.status}`);
      const payload = z
        .object({
          status: z.literal('completed'),
          output: z.array(
            z.object({
              content: z
                .array(
                  z.object({ type: z.string(), text: z.string().optional() }),
                )
                .optional(),
            }),
          ),
        })
        .parse(raw);
      const text = payload.output
        .flatMap((item) => item.content ?? [])
        .filter((item) => item.type === 'output_text')
        .map((item) => item.text ?? '')
        .join('');
      const parsed = schema.parse(JSON.parse(text));
      validate?.(parsed);
      await record({
        status: 'completed',
        request: requestBody,
        rawResponse: raw,
        parsed,
        durationMs: Date.now() - startedAt,
      });
      return parsed;
    } catch (error) {
      await record({
        status: 'failed',
        request: requestBody,
        rawResponse: raw,
        durationMs: Date.now() - startedAt,
        error: error instanceof Error ? error.message : 'Provider failed',
      });
      throw error;
    }
  }
  async detectAudio(
    context: SimpleContext,
    audio: AudioEvidence,
    record: SimpleRequestRecorder,
  ) {
    const instructions = simpleAudioInstructions(
      context.learner.targetLanguage,
    );
    const pcm = await this.transcode(audio.bytes);
    const tool = {
      type: 'function',
      name: 'note_errors',
      description:
        'Note detected errors and report what you heard in the audio.',
      parameters: providerSchema(simpleAudioDetectionSchema),
    };
    const request = {
      instructions,
      max_output_tokens: 2_400,
      tool,
      audio: {
        sourceId: audio.sourceId,
        startMs: audio.startMs,
        endMs: audio.endMs,
        sourceMediaType: audio.mediaType,
        format: 'pcm_s16le_24000_mono',
        bytes: pcm.length,
        sha256: createHash('sha256').update(pcm).digest('hex'),
      },
    };
    for (let attempt = 1; attempt <= 2; attempt++) {
      const startedAt = Date.now();
      let connection: RealtimeEvaluationConnection | undefined;
      let raw: unknown = null;
      try {
        connection = await this.connect(
          this.config.OPENAI_API_KEY,
          this.config.OPENAI_REALTIME_EVALUATION_MODEL,
          this.config.OPENAI_REALTIME_EVALUATION_TIMEOUT_MS,
        );
        await connection.configure({
          instructions,
          tools: [tool],
          maxOutputTokens: 2_400,
        });
        connection.appendAudio(pcm);
        await connection.commitAudio();
        const response = await connection.requestResponse([tool], {
          type: 'function',
          name: 'note_errors',
        });
        raw = response;
        // Commentary is retained in rawResponse, but only the validated tool
        // arguments become inspection findings.
        if (response.malformedOutput)
          throw new Error(
            'Audio inspection returned a malformed function call',
          );
        if (response.calls.length !== 1)
          throw new Error(
            `Audio inspection returned ${response.calls.length} function calls; expected one`,
          );
        if (response.calls[0]?.name !== 'note_errors')
          throw new Error(
            `Audio inspection called unexpected tool: ${response.calls[0]?.name}`,
          );
        const result = simpleAudioDetectionSchema.parse(
          JSON.parse(response.calls[0]!.argumentsJson),
        );
        await record({
          status: 'completed',
          attempt,
          request,
          rawResponse: raw,
          parsed: result,
          durationMs: Date.now() - startedAt,
        });
        return result;
      } catch (error) {
        await record({
          status: 'failed',
          attempt,
          request,
          rawResponse:
            error instanceof RealtimeResponseStatusError
              ? {
                  providerResponse: error.providerResponse,
                  responseId: error.responseId,
                  status: error.status,
                  statusDetails: error.statusDetails,
                  usage: error.usage,
                }
              : raw,
          durationMs: Date.now() - startedAt,
          error:
            error instanceof Error ? error.message : 'Audio inspection failed',
        });
        if (attempt === 2) throw error;
      } finally {
        connection?.close();
      }
    }
    throw new Error('Audio inspection did not complete');
  }
}
