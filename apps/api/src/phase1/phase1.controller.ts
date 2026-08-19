import { DomainError } from '@language-learner/backend';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AuthGuard } from '../auth/auth.guard.js';
import { Phase1Service } from './phase1.service.js';

const learnerSchema = z.object({
  primaryLanguage: z.string().min(2).max(35),
  targetLanguage: z.string().min(2).max(35),
  approximateLevel: z.enum([
    'beginner',
    'elementary',
    'intermediate',
    'upper_intermediate',
    'advanced',
  ]),
  tutorSpeechSpeed: z.enum(['slow', 'normal']),
  correctionPreference: z.enum(['minimal', 'balanced', 'frequent']),
});
const createSessionSchema = z.object({ taskId: z.string().uuid() });
const turnSchema = z.object({
  id: z.string().uuid(),
  speaker: z.enum(['learner', 'tutor']),
  startedAtMs: z.number().int().nonnegative(),
  endedAtMs: z.number().int().nonnegative(),
  detectedLanguage: z.string().max(35).nullable(),
  liveTranscript: z.string().max(20_000),
  evaluationTranscript: z.string().max(20_000).nullable().default(null),
  audioReferenceId: z.string().uuid().nullable().default(null),
  metadata: z.record(z.string(), z.unknown()).default({}),
});
const eventSchema = z.object({
  clientEventId: z.string().uuid(),
  type: z.enum([
    'hint_used',
    'learning_candidate',
    'task_criterion_completed',
    'user_saved_vocabulary',
    'task_completion_requested',
    'language_switch',
  ]),
  turnId: z.string().uuid().nullable().default(null),
  payload: z.record(z.string(), z.unknown()),
});
const endSchema = z.object({
  reason: z.enum(['natural', 'learner_exit', 'time_limit', 'failure']),
});

@Controller('v1')
@UseGuards(AuthGuard)
export class Phase1Controller {
  constructor(private readonly phase1: Phase1Service) {}

  @Get('me/learner-profile')
  learner(@Req() request: FastifyRequest) {
    const learner = this.phase1.getLearner(this.subject(request));
    if (!learner) throw new NotFoundException('Learner profile not found');
    return learner;
  }

  @Patch('me/learner-profile')
  updateLearner(@Body() body: unknown, @Req() request: FastifyRequest) {
    return this.call(() =>
      this.phase1.updateLearner(
        this.subject(request),
        learnerSchema.parse(body),
      ),
    );
  }

  @Get('tasks')
  tasks() {
    return { items: this.phase1.listTasks() };
  }

  @Get('tasks/:taskId')
  task(@Param('taskId') taskId: string) {
    const task = this.phase1.getTask(taskId);
    if (!task) throw new NotFoundException('Task not found');
    return task;
  }

  @Post('sessions')
  createSession(@Body() body: unknown, @Req() request: FastifyRequest) {
    return this.call(() => {
      const command = createSessionSchema.parse(body);
      return this.phase1.createSession(this.subject(request), command.taskId);
    });
  }

  @Get('sessions/:sessionId')
  session(
    @Param('sessionId') sessionId: string,
    @Req() request: FastifyRequest,
  ) {
    return this.call(() =>
      this.phase1.getSession(this.subject(request), sessionId),
    );
  }

  @Post('sessions/:sessionId/activate')
  activate(
    @Param('sessionId') sessionId: string,
    @Req() request: FastifyRequest,
  ) {
    return this.call(() =>
      this.phase1.activateSession(this.subject(request), sessionId),
    );
  }

  @Post('sessions/:sessionId/turns')
  addTurn(
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    return this.call(() =>
      this.phase1.addTurn(
        this.subject(request),
        sessionId,
        turnSchema.parse(body),
      ),
    );
  }

  @Post('sessions/:sessionId/events')
  addEvent(
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    return this.call(() => {
      const event = eventSchema.parse(body);
      return this.phase1.ingestEvent(this.subject(request), sessionId, {
        id: event.clientEventId,
        type: event.type,
        turnId: event.turnId,
        payload: event.payload,
        createdAt: new Date(),
      });
    });
  }

  @Post('sessions/:sessionId/end')
  end(
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    return this.call(() => {
      const command = endSchema.parse(body);
      return this.phase1.endSession(
        this.subject(request),
        sessionId,
        command.reason,
      );
    });
  }

  private subject(request: FastifyRequest): string {
    return request.authenticatedPrincipal!.externalSubject;
  }

  private call<T>(operation: () => T): T {
    try {
      return operation();
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new BadRequestException(error.flatten());
      }
      if (error instanceof DomainError) {
        if (error.code === 'not_found' || error.code === 'not_owned') {
          throw new NotFoundException(error.message);
        }
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}
