import { DomainError, realtimeTutorToolNames } from '@language-learner/backend';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AuthGuard } from '../auth/auth.guard.js';
import { uuidPathParameterSchema } from '../phase1/phase1.contracts.js';
import { RealtimeRoleplayService } from './realtime-roleplay.service.js';

export const realtimeToolCallInputSchema = z.strictObject({
  clientEventId: z.string().uuid(),
  providerCallId: z.string().min(1).max(200),
  name: z.enum(realtimeTutorToolNames),
  arguments: z.unknown(),
});

@Controller('v1/sessions/:sessionId/realtime')
@UseGuards(AuthGuard)
export class RealtimeController {
  constructor(
    @Inject(RealtimeRoleplayService)
    private readonly realtime: RealtimeRoleplayService,
  ) {}

  @Post('connection')
  connection(
    @Param('sessionId') sessionId: string,
    @Req() request: FastifyRequest,
  ) {
    return this.call(() =>
      this.realtime.createConnection(
        request.authenticatedPrincipal!.externalSubject,
        uuidPathParameterSchema.parse(sessionId),
      ),
    );
  }

  @Post('tools')
  toolCall(
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    return this.call(() =>
      this.realtime.ingestToolCall(
        request.authenticatedPrincipal!.externalSubject,
        uuidPathParameterSchema.parse(sessionId),
        realtimeToolCallInputSchema.parse(body),
      ),
    );
  }

  private async call<T>(operation: () => T | Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new BadRequestException(error.flatten());
      }
      if (error instanceof DomainError) {
        if (error.code === 'conflict') {
          throw new ConflictException(error.message);
        }
        if (error.code === 'not_found' || error.code === 'not_owned') {
          throw new NotFoundException(error.message);
        }
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}
