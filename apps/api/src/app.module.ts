import { type DynamicModule, Module } from '@nestjs/common';
import { DatabaseConnection } from '@language-learner/database';
import { AuthGuard, AUTHENTICATOR } from './auth/auth.guard.js';
import { createAuthenticator } from './auth/authentication.js';
import type { AppConfig } from './config.js';
import { APP_DATABASE, DatabaseLifecycle } from './database.js';
import { HealthController } from './health.controller.js';
import { Phase1Controller } from './phase1/phase1.controller.js';
import { Phase1Repository } from './phase1/phase1.repository.js';
import { Phase1Service } from './phase1/phase1.service.js';
import { OpenAIRealtimeProvider } from './realtime/openai-realtime.provider.js';
import { RealtimeController } from './realtime/realtime.controller.js';
import { SpikeSessionService } from './realtime/spike-session.service.js';

@Module({})
export class AppModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, RealtimeController, Phase1Controller],
      providers: [
        { provide: 'APP_CONFIG', useValue: config },
        {
          provide: APP_DATABASE,
          useFactory: () => new DatabaseConnection(config.DATABASE_URL),
        },
        {
          provide: Phase1Repository,
          useFactory: (connection: DatabaseConnection) =>
            new Phase1Repository(connection),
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
        SpikeSessionService,
      ],
    };
  }
}
