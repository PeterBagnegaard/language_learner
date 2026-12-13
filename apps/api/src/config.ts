import { config as loadDotEnv } from 'dotenv';
import { z } from 'zod';

loadDotEnv({ path: new URL('../../../.env', import.meta.url), quiet: true });

const schema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().positive().default(3001),
    WEB_ORIGIN: z.string().url().default('http://localhost:3000'),
    AUTH_MODE: z.enum(['clerk', 'development']).default('development'),
    DEV_AUTH_SUBJECT: z.string().min(1).default('local-spike-user'),
    CLERK_SECRET_KEY: z.string().min(1).optional(),
    CLERK_PUBLISHABLE_KEY: z.string().min(1).optional(),
    CLERK_JWT_KEY: z.string().min(1).optional(),
    CLERK_AUTHORIZED_PARTIES: z.string().default('http://localhost:3000'),
    OPENAI_API_KEY: z.string().min(1).optional(),
    OPENAI_REALTIME_MODEL: z.string().min(1).default('gpt-realtime-2.1'),
    OPENAI_REALTIME_TRANSCRIPTION_MODEL: z
      .string()
      .min(1)
      .default('gpt-transcribe'),
    OPENAI_TEXT_CONVERSATION_MODEL: z.string().min(1).default('gpt-5.4-mini'),
    OPENAI_TASK_KEYWORD_MODEL: z.string().min(1).default('gpt-5.4-mini'),
    OPENAI_EVALUATION_TUTOR_MODEL: z.string().min(1).default('gpt-5.4-mini'),
    EVALUATION_STRATEGY: z
      .enum([
        'transcript_first_v1',
        'realtime_audio_v1',
        'hybrid_audio_text_v1',
        'simple_audio_text_v1',
      ])
      .default('simple_audio_text_v1'),
    AUDIO_RETENTION_DAYS: z.coerce.number().int().positive().default(30),
    OBJECT_STORAGE_ENDPOINT: z.string().url().default('http://localhost:9000'),
    OBJECT_STORAGE_PUBLIC_ENDPOINT: z.string().url().optional(),
    OBJECT_STORAGE_REGION: z.string().min(1).default('us-east-1'),
    OBJECT_STORAGE_BUCKET: z.string().min(3).default('language-learner-media'),
    OBJECT_STORAGE_ACCESS_KEY: z.string().min(1).default('language_learner'),
    OBJECT_STORAGE_SECRET_KEY: z
      .string()
      .min(1)
      .default('local-development-only'),
    DATABASE_URL: z
      .string()
      .url()
      .default(
        'postgres://language_learner:local-development-only@localhost:5432/language_learner',
      ),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV === 'production' && value.AUTH_MODE === 'development') {
      context.addIssue({
        code: 'custom',
        path: ['AUTH_MODE'],
        message: 'Development authentication is forbidden in production',
      });
    }

    if (
      value.AUTH_MODE === 'clerk' &&
      (!value.CLERK_SECRET_KEY || !value.CLERK_PUBLISHABLE_KEY)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['AUTH_MODE'],
        message:
          'Clerk mode requires CLERK_SECRET_KEY and CLERK_PUBLISHABLE_KEY',
      });
    }
  });

export type AppConfig = z.infer<typeof schema>;

export function loadConfig(
  environment: NodeJS.ProcessEnv = process.env,
): AppConfig {
  return schema.parse(environment);
}
