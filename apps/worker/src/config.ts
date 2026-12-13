import { config as loadDotEnv } from 'dotenv';
import { z } from 'zod';

loadDotEnv({ path: new URL('../../../.env', import.meta.url), quiet: true });

const schema = z.object({
  DATABASE_URL: z
    .string()
    .url()
    .default(
      'postgres://language_learner:local-development-only@localhost:5432/language_learner',
    ),
  OPENAI_API_KEY: z.string().min(1),
  OPENAI_EVALUATION_TRANSCRIPTION_MODEL: z
    .string()
    .min(1)
    .default('gpt-transcribe'),
  OPENAI_WRITTEN_EVALUATION_MODEL: z.string().min(1).default('gpt-5.4-mini'),
  OPENAI_EVALUATION_MODEL: z.string().min(1).default('gpt-5.4-mini'),
  OPENAI_HYBRID_ADJUDICATION_MODEL: z
    .string()
    .min(1)
    .default('gpt-5.4-2026-03-05'),
  HYBRID_ADJUDICATION_CONCURRENCY: z.coerce
    .number()
    .int()
    .min(1)
    .max(8)
    .default(3),
  OPENAI_AUDIO_VERIFICATION_MODEL: z.string().min(1).default('gpt-audio-1.5'),
  OPENAI_REALTIME_EVALUATION_MODEL: z
    .string()
    .min(1)
    .default('gpt-realtime-2.1-mini'),
  OPENAI_REALTIME_EVALUATION_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(5_000)
    .default(60_000),
  EVALUATION_STRATEGY: z
    .enum([
      'transcript_first_v1',
      'realtime_audio_v1',
      'hybrid_audio_text_v1',
      'simple_audio_text_v1',
    ])
    .default('simple_audio_text_v1'),
  OBJECT_STORAGE_ENDPOINT: z.string().url().default('http://localhost:9000'),
  OBJECT_STORAGE_REGION: z.string().min(1).default('us-east-1'),
  OBJECT_STORAGE_BUCKET: z.string().min(3).default('language-learner-media'),
  OBJECT_STORAGE_ACCESS_KEY: z.string().min(1).default('language_learner'),
  OBJECT_STORAGE_SECRET_KEY: z
    .string()
    .min(1)
    .default('local-development-only'),
  EVALUATION_OUTBOX_POLL_MS: z.coerce.number().int().min(250).default(2_000),
});

export type WorkerConfig = z.infer<typeof schema>;

export function loadWorkerConfig(
  environment: NodeJS.ProcessEnv = process.env,
): WorkerConfig {
  return schema.parse(environment);
}
