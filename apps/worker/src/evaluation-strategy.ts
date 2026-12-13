import { OpenAIWrittenEvaluationProvider } from './written-evaluation.provider.js';
import { WrittenTextEvaluationStrategy } from '@language-learner/backend';
import { createHash, randomUUID } from 'node:crypto';
import { OpenAISimpleEvaluationProvider } from './simple-evaluation.provider.js';
import {
  HybridAudioTextEvaluationStrategy,
  SimpleAudioTextEvaluationStrategy,
  RealtimeAudioEvaluationStrategy,
  TranscriptFirstEvaluationStrategy,
  type SessionEvaluationStrategy,
} from '@language-learner/backend';
import type { DatabaseConnection } from '@language-learner/database';
import { S3EvaluationAudioEvidenceProvider } from './audio-evidence.js';
import type { WorkerConfig } from './config.js';
import {
  OpenAIAudioVerificationProvider,
  OpenAIEvaluationProposalProvider,
  OpenAIEvaluationTranscriptionProvider,
} from './openai-evaluation.providers.js';
import { OpenAIRealtimeOpportunityDiscoveryProvider } from './openai-realtime-evaluation.provider.js';

/**
 * The composition root is the only place that chooses an evaluation modality.
 * A future full-audio/speech strategy is added here while the job service,
 * persistence model, and HTTP contract continue using the domain boundary.
 */
export function createEvaluationStrategy(
  config: WorkerConfig,
  connection: DatabaseConnection,
  strategyKey:
    | WorkerConfig['EVALUATION_STRATEGY']
    | 'written_text_v1' = config.EVALUATION_STRATEGY,
): SessionEvaluationStrategy {
  if (strategyKey === 'written_text_v1')
    return new WrittenTextEvaluationStrategy(
      new OpenAIWrittenEvaluationProvider(config),
      randomUUID,
    );
  const audioEvidence = new S3EvaluationAudioEvidenceProvider(
    connection,
    config,
  );
  const transcription = new OpenAIEvaluationTranscriptionProvider(config);
  switch (strategyKey) {
    case 'simple_audio_text_v1':
      return new SimpleAudioTextEvaluationStrategy(
        audioEvidence,
        transcription,
        new OpenAISimpleEvaluationProvider(config),
        {
          newId: randomUUID,
          hash: (value) => createHash('sha256').update(value).digest('hex'),
        },
      );
    case 'transcript_first_v1':
      return new TranscriptFirstEvaluationStrategy(
        audioEvidence,
        transcription,
        new OpenAIEvaluationProposalProvider(config),
        new OpenAIAudioVerificationProvider(config),
      );
    case 'realtime_audio_v1':
      return new RealtimeAudioEvaluationStrategy(
        audioEvidence,
        transcription,
        new OpenAIRealtimeOpportunityDiscoveryProvider(config),
      );
    case 'hybrid_audio_text_v1': {
      const language = new OpenAIEvaluationProposalProvider(
        config,
        config.OPENAI_HYBRID_ADJUDICATION_MODEL,
      );
      return new HybridAudioTextEvaluationStrategy(
        audioEvidence,
        transcription,
        new OpenAIRealtimeOpportunityDiscoveryProvider(config),
        language,
        new OpenAIAudioVerificationProvider(config),
        350,
        2,
        config.HYBRID_ADJUDICATION_CONCURRENCY,
      );
    }
  }
}
