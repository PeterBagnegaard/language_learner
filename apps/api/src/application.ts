import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { ApiErrorFilter } from './api-error.filter.js';
import { AppModule } from './app.module.js';
import type { AppConfig } from './config.js';

export async function createApplication(
  config: AppConfig,
  options: { logger?: boolean } = {},
): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register(config),
    new FastifyAdapter({ logger: options.logger ?? true }),
    options.logger === false ? { logger: false } : {},
  );
  app.enableShutdownHooks();
  app.useGlobalFilters(new ApiErrorFilter());
  app.enableCors({
    origin: config.WEB_ORIGIN,
    methods: ['GET', 'PATCH', 'POST', 'PUT', 'DELETE'],
  });
  return app;
}
