import {
  BadRequestException,
  Body,
  Controller,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AuthGuard } from '../auth/auth.guard.js';
import { OpenAIRealtimeProvider } from './openai-realtime.provider.js';
import { SpikeSessionService } from './spike-session.service.js';

const spikeEventSchema = z.object({
  eventId: z.string().uuid(),
  functionName: z.literal('record_spike_event'),
  arguments: z.object({ proof: z.string().min(1).max(200) }),
});

@Controller('v1/realtime')
@UseGuards(AuthGuard)
export class RealtimeController {
  constructor(
    @Inject(OpenAIRealtimeProvider)
    private readonly provider: OpenAIRealtimeProvider,
    @Inject(SpikeSessionService)
    private readonly sessions: SpikeSessionService,
  ) {}

  @Post('sessions')
  async create(@Req() request: FastifyRequest) {
    const subject = request.authenticatedPrincipal!.externalSubject;
    const session = this.sessions.create(subject);
    const safetyIdentifier = createHash('sha256').update(subject).digest('hex');
    const secret = await this.provider.createClientSecret(safetyIdentifier);

    return {
      applicationSessionId: session.id,
      clientSecret: secret.value,
      ...(secret.expiresAt ? { expiresAt: secret.expiresAt } : {}),
    };
  }

  @Post('sessions/:sessionId/events')
  recordEvent(
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    const parsed = spikeEventSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const status = this.sessions.recordEvent(
      sessionId,
      request.authenticatedPrincipal!.externalSubject,
      {
        id: parsed.data.eventId,
        proof: parsed.data.arguments.proof,
      },
    );
    if (status === 'not_found') throw new NotFoundException();
    if (status === 'ended') throw new BadRequestException('Session has ended');
    return { accepted: true, duplicate: status === 'duplicate' };
  }

  @Post('sessions/:sessionId/end')
  end(@Param('sessionId') sessionId: string, @Req() request: FastifyRequest) {
    const session = this.sessions.end(
      sessionId,
      request.authenticatedPrincipal!.externalSubject,
    );
    if (!session) throw new NotFoundException();
    return {
      status: session.status,
      recordedEventCount: session.events.length,
    };
  }
}
