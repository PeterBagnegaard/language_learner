import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  TranscriptFirstEvaluationStrategy,
  adjudicateEvaluation,
  goldenCaseSchema,
  scoreGoldenCase,
  type AudioEvidence,
  type EvaluationAudioEvidenceProvider,
  type EvaluationAudioSource,
  type GoldenCase,
  type SessionEvaluationInput,
} from '@language-learner/backend';
import { z } from 'zod';
import { slicePcmWav } from './audio-evidence.js';
import { loadWorkerConfig } from './config.js';
import {
  OpenAIAudioVerificationProvider,
  OpenAIEvaluationProposalProvider,
  OpenAIEvaluationTranscriptionProvider,
} from './openai-evaluation.providers.js';

const datasetSchema = z.strictObject({
  version: z.number().int().positive(),
  description: z.string().min(1),
  cases: z.array(goldenCaseSchema).min(1),
});

const datasetDirectory = fileURLToPath(
  new URL('../../../tests/golden/evaluation/v1/', import.meta.url),
);

async function main(): Promise<void> {
  const config = loadWorkerConfig();
  const dataset = datasetSchema.parse(
    JSON.parse(await readFile(`${datasetDirectory}manifest.json`, 'utf8')),
  );
  const totals = {
    truePositives: 0,
    falsePositives: 0,
    falseNegatives: 0,
    recommendedExpected: 0,
    recommendedFound: 0,
    classificationCorrect: 0,
    classificationTotal: 0,
    alignmentCorrect: 0,
    alignmentTotal: 0,
    transcriptWords: 0,
    transcriptWordErrors: 0,
  };
  const cases = [];

  for (const goldenCase of dataset.cases) {
    const audio = new GoldenAudioEvidenceProvider(goldenCase);
    const strategy = new TranscriptFirstEvaluationStrategy(
      audio,
      new OpenAIEvaluationTranscriptionProvider(config),
      new OpenAIEvaluationProposalProvider(config),
      new OpenAIAudioVerificationProvider(config),
    );
    const input = sessionInput(goldenCase);
    const result = await strategy.evaluate(input);
    const adjudicated = adjudicateEvaluation(result, input);
    const score = scoreGoldenCase(goldenCase, adjudicated.observations);
    const evaluatedTranscript = adjudicated.transcript.segments
      .filter(({ speaker }) => speaker === 'learner')
      .map(({ text }) => text)
      .join(' ');
    const transcriptDistance = wordDistance(
      goldenCase.authoritativeTranscript,
      evaluatedTranscript,
    );
    totals.truePositives += score.detection.truePositives;
    totals.falsePositives += score.detection.falsePositives;
    totals.falseNegatives += score.detection.falseNegatives;
    const recommendedExpected = goldenCase.expectedObservations.filter(
      ({ recommendationExpectation }) =>
        recommendationExpectation === 'must_recommend',
    ).length;
    totals.recommendedExpected += recommendedExpected;
    totals.recommendedFound += score.recommendation.requiredFound;
    totals.classificationCorrect += score.classification.correct;
    totals.classificationTotal += score.classification.total;
    totals.alignmentCorrect += score.alignment.correct;
    totals.alignmentTotal += score.alignment.total;
    totals.transcriptWords += transcriptDistance.referenceWords;
    totals.transcriptWordErrors += transcriptDistance.errors;
    cases.push({
      id: goldenCase.id,
      score,
      transcript: {
        authoritative: goldenCase.authoritativeTranscript,
        evaluated: evaluatedTranscript,
        wordErrorRate: ratio(
          transcriptDistance.errors,
          transcriptDistance.referenceWords,
        ),
      },
      proposals: adjudicated.proposals.map((proposal) => ({
        id: proposal.id,
        type: proposal.type,
        observedForm: proposal.observedForm,
        expectedForm: proposal.expectedForm,
        disposition: proposal.disposition,
        dispositionReason: proposal.dispositionReason,
        audioVerification: proposal.audioVerification?.outcome ?? null,
      })),
      observations: adjudicated.observations,
    });
  }

  const summary = {
    datasetVersion: dataset.version,
    strategy: 'transcript_first_v1',
    caseCount: cases.length,
    syntheticCaseCount: dataset.cases.filter(({ synthetic }) => synthetic)
      .length,
    precision: ratio(
      totals.truePositives,
      totals.truePositives + totals.falsePositives,
    ),
    recall: ratio(
      totals.truePositives,
      totals.truePositives + totals.falseNegatives,
    ),
    recommendationRecall: ratio(
      totals.recommendedFound,
      totals.recommendedExpected,
    ),
    classificationAccuracy: ratio(
      totals.classificationCorrect,
      totals.classificationTotal,
    ),
    alignmentAccuracy: ratio(totals.alignmentCorrect, totals.alignmentTotal),
    transcriptWordErrorRate: ratio(
      totals.transcriptWordErrors,
      totals.transcriptWords,
    ),
    totals,
  };
  process.stdout.write(`${JSON.stringify({ summary, cases }, null, 2)}\n`);

  if (
    process.argv.includes('--assert') &&
    (summary.precision < 0.8 ||
      summary.recall < 0.7 ||
      summary.recommendationRecall < 0.7)
  ) {
    process.exitCode = 1;
  }
}

class GoldenAudioEvidenceProvider implements EvaluationAudioEvidenceProvider {
  constructor(private readonly goldenCase: GoldenCase) {}

  async readComplete(source: EvaluationAudioSource): Promise<AudioEvidence> {
    const bytes = await readFile(
      `${datasetDirectory}${this.goldenCase.audioFile}`,
    );
    return {
      sourceId: source.id,
      mediaType: source.mediaType,
      bytes,
      startMs: 0,
      endMs: this.goldenCase.durationMs,
    };
  }

  async readSpan(
    source: EvaluationAudioSource,
    startMs: number,
    endMs: number,
  ): Promise<AudioEvidence | null> {
    const complete = await this.readComplete(source);
    const bytes = slicePcmWav(complete.bytes, startMs, endMs);
    return bytes
      ? {
          sourceId: source.id,
          mediaType: 'audio/wav',
          bytes,
          startMs,
          endMs: Math.min(endMs, this.goldenCase.durationMs),
        }
      : null;
  }
}

function sessionInput(goldenCase: GoldenCase): SessionEvaluationInput {
  const turnId = '00000000-0000-4000-8000-000000000003';
  const audioId = '00000000-0000-4000-8000-000000000004';
  return {
    sessionId: '00000000-0000-4000-8000-000000000001',
    learner: {
      id: '00000000-0000-4000-8000-000000000002',
      ownerUserId: 'golden-owner',
      primaryLanguage: goldenCase.primaryLanguage,
      targetLanguage: goldenCase.targetLanguage,
      approximateLevel: 'elementary',
      tutorSpeechSpeed: 'normal',
      correctionPreference: 'balanced',
    },
    task: {
      id: '00000000-0000-4000-8000-000000000005',
      version: 1,
      type: 'roleplay',
      title: 'Order ice cream',
      scenario: 'The learner orders ice cream from a server.',
      primaryLanguage: goldenCase.primaryLanguage,
      targetLanguage: goldenCase.targetLanguage,
      learnerRole: 'Customer',
      tutorRole: 'Server',
      objective: 'Order and complete the purchase.',
      criteria: [
        {
          id: '00000000-0000-4000-8000-000000000006',
          key: 'complete-order',
          description: 'Complete the order.',
          required: true,
          position: 0,
        },
      ],
    },
    turns: [
      {
        id: turnId,
        speaker: 'learner',
        startedAtMs: 0,
        endedAtMs: goldenCase.durationMs,
        detectedLanguage: goldenCase.targetLanguage,
        liveTranscript: goldenCase.liveTranscript,
        audioReferenceId: audioId,
        metadata: { goldenCaseId: goldenCase.id },
      },
    ],
    events: [],
    audioSources: [
      {
        id: audioId,
        trackKind: 'learner_audio',
        mediaType: 'audio/wav',
        durationMs: goldenCase.durationMs,
        timelineStartMs: 0,
      },
    ],
  };
}

function wordDistance(
  reference: string,
  hypothesis: string,
): { errors: number; referenceWords: number } {
  const left = words(reference);
  const right = words(hypothesis);
  const previous = right.map((_, index) => index + 1);
  previous.unshift(0);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1]! + 1,
        previous[rightIndex]! + 1,
        previous[rightIndex - 1]! +
          (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return {
    errors: previous[right.length] ?? left.length,
    referenceWords: left.length,
  };
}

function words(value: string): string[] {
  return normalize(value).split(' ').filter(Boolean);
}

function normalize(value: string | null): string {
  return (
    value
      ?.normalize('NFKC')
      .toLocaleLowerCase()
      .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
      .replaceAll(/\s+/g, ' ')
      .trim() ?? ''
  );
}

function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 1 : numerator / denominator;
}

void main().catch((error) => {
  process.stderr.write(
    `Golden evaluation failed: ${error instanceof Error ? error.message : 'unknown error'}\n`,
  );
  process.exitCode = 1;
});
