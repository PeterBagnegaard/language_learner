import { TextConversationController } from './text-conversation/text-conversation.controller.js';
import {
  TextConversationService,
  TEXT_CONVERSATION_PROVIDER,
} from './text-conversation/text-conversation.service.js';
import { OpenAITextConversationProvider } from './text-conversation/openai-text-conversation.provider.js';
import { TaskKeywordController } from './task-keywords/task-keyword.controller.js';
import {
  TaskKeywordService,
  TASK_KEYWORD_PROVIDER,
} from './task-keywords/task-keyword.service.js';
import { OpenAITaskKeywordProvider } from './task-keywords/openai-task-keyword.provider.js';
import { DictionaryController } from './dictionary/dictionary.controller.js';
import { DictionaryService } from './dictionary/dictionary.service.js';
import { type DynamicModule, Module } from '@nestjs/common';
import { DatabaseConnection } from '@language-learner/database';
import { AuthGuard, AUTHENTICATOR } from './auth/auth.guard.js';
import { createAuthenticator } from './auth/authentication.js';
import type { AppConfig } from './config.js';
import { APP_DATABASE, DatabaseLifecycle } from './database.js';
import { HealthController } from './health.controller.js';
import { EvaluationController } from './evaluation/evaluation.controller.js';
import { EvaluationQueryRepository } from './evaluation/evaluation.repository.js';
import { EvaluationService } from './evaluation/evaluation.service.js';
import { OpenAIEvaluationTutorProvider } from './evaluation/openai-evaluation-tutor.provider.js';
import { MediaController } from './media/media.controller.js';
import { MediaRepository } from './media/media.repository.js';
import { MediaService } from './media/media.service.js';
import { S3ObjectStorageProvider } from './media/object-storage.js';
import { Phase1Controller } from './phase1/phase1.controller.js';
import { Phase1Repository } from './phase1/phase1.repository.js';
import { Phase1Service } from './phase1/phase1.service.js';
import { OpenAIRealtimeProvider } from './realtime/openai-realtime.provider.js';
import { RealtimeController } from './realtime/realtime.controller.js';
import { RealtimeRoleplayService } from './realtime/realtime-roleplay.service.js';

@Module({})
export class AppModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        TextConversationController,
        DictionaryController,
        TaskKeywordController,
        HealthController,
        EvaluationController,
        RealtimeController,
        Phase1Controller,
        MediaController,
      ],
      providers: [
        TextConversationService,
        {
          provide: TEXT_CONVERSATION_PROVIDER,
          useFactory: () => new OpenAITextConversationProvider(config),
        },
        DictionaryService,
        TaskKeywordService,
        {
          provide: TASK_KEYWORD_PROVIDER,
          useFactory: () => new OpenAITaskKeywordProvider(config),
        },
        { provide: 'APP_CONFIG', useValue: config },
        {
          provide: EvaluationQueryRepository,
          useFactory: (connection: DatabaseConnection) =>
            new EvaluationQueryRepository(connection),
          inject: [APP_DATABASE],
        },
        {
          provide: APP_DATABASE,
          useFactory: () => new DatabaseConnection(config.DATABASE_URL),
        },
        {
          provide: Phase1Repository,
          useFactory: (connection: DatabaseConnection) =>
            new Phase1Repository(connection, config.EVALUATION_STRATEGY),
          inject: [APP_DATABASE],
        },
        {
          provide: MediaRepository,
          useFactory: (connection: DatabaseConnection) =>
            new MediaRepository(connection),
          inject: [APP_DATABASE],
        },
        { provide: AUTHENTICATOR, useValue: createAuthenticator(config) },
        {
          provide: OpenAIRealtimeProvider,
          useFactory: () => new OpenAIRealtimeProvider(config),
        },
        AuthGuard,
        DatabaseLifecycle,
        Phase1Service,
        EvaluationService,
        {
          provide: OpenAIEvaluationTutorProvider,
          useFactory: () => new OpenAIEvaluationTutorProvider(config),
        },
        RealtimeRoleplayService,
        MediaService,
        {
          provide: S3ObjectStorageProvider,
          useFactory: () => new S3ObjectStorageProvider(config),
        },
      ],
    };
  }
}
