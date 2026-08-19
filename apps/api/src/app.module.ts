import { Module } from '@nestjs/common';
import { AuthGuard, AUTHENTICATOR } from './auth/auth.guard.js';
import { createAuthenticator } from './auth/authentication.js';
import { loadConfig } from './config.js';
import { HealthController } from './health.controller.js';
import { Phase1Controller } from './phase1/phase1.controller.js';
import { Phase1Service } from './phase1/phase1.service.js';
import { OpenAIRealtimeProvider } from './realtime/openai-realtime.provider.js';
import { RealtimeController } from './realtime/realtime.controller.js';
import { SpikeSessionService } from './realtime/spike-session.service.js';

const config = loadConfig();

@Module({
  controllers: [HealthController, RealtimeController, Phase1Controller],
  providers: [
    { provide: 'APP_CONFIG', useValue: config },
    { provide: AUTHENTICATOR, useValue: createAuthenticator(config) },
    {
      provide: OpenAIRealtimeProvider,
      useFactory: () => new OpenAIRealtimeProvider(config),
    },
    AuthGuard,
    Phase1Service,
    SpikeSessionService,
  ],
})
export class AppModule {}
