import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sessionResponseSchema } from '../phase1/phase1.contracts.js';
import { AuthGuard } from '../auth/auth.guard.js';
import { TextConversationService } from './text-conversation.service.js';

export const textStartInputSchema = z.strictObject({
  requestId: z.string().uuid(),
});
export const textMessageInputSchema = textStartInputSchema.extend({
  text: z
    .string()
    .min(1)
    .max(4_000)
    .refine((text) => text.trim().length > 0, 'Message is empty'),
  expectedSessionVersion: z.number().int().positive(),
});
export const textStateResponseSchema = z.strictObject({
  session: sessionResponseSchema,
  pendingRequest: z
    .strictObject({
      requestId: z.string().uuid(),
      text: z.string().nullable(),
      retryable: z.boolean(),
      retryAfterMs: z.number().nonnegative(),
    })
    .nullable(),
});

@Controller('v1/sessions/:sessionId/text')
@UseGuards(AuthGuard)
export class TextConversationController {
  constructor(
    @Inject(TextConversationService)
    private readonly service: TextConversationService,
  ) {}
  @Get()
  async state(
    @Req() request: FastifyRequest,
    @Param('sessionId') sessionId: string,
  ) {
    const result = await this.service.state(
      request.authenticatedPrincipal!.externalSubject,
      z.string().uuid().parse(sessionId),
    );
    return {
      ...result,
      session: {
        ...result.session,
        completedCriterionIds: [...result.session.completedCriterionIds],
      },
    };
  }
  @Post('start')
  async start(
    @Req() request: FastifyRequest,
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
  ) {
    const command = textStartInputSchema.parse(body);
    return this.response(
      await this.service.send(
        request.authenticatedPrincipal!.externalSubject,
        z.string().uuid().parse(sessionId),
        { ...command, text: null },
      ),
    );
  }
  @Post('messages')
  async send(
    @Req() request: FastifyRequest,
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
  ) {
    return this.response(
      await this.service.send(
        request.authenticatedPrincipal!.externalSubject,
        z.string().uuid().parse(sessionId),
        textMessageInputSchema.parse(body),
      ),
    );
  }
  private response(
    session: Awaited<ReturnType<TextConversationService['send']>>,
  ) {
    return {
      ...session,
      completedCriterionIds: [...session.completedCriterionIds],
    };
  }
}
