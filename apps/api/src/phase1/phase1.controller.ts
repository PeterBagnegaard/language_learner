import {
  DomainError,
  sessionEventSchema,
  type SessionState,
} from '@language-learner/backend';
import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  Get,
  Headers,
  Inject,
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
import {
  createSessionInputSchema,
  createTaskInputSchema,
  endSessionInputSchema,
  idempotencyKeySchema,
  learnerInputSchema,
  sessionEventInputSchema,
  turnInputSchema,
  updateTaskInputSchema,
  uuidPathParameterSchema,
} from './phase1.contracts.js';
import { Phase1Service } from './phase1.service.js';

@Controller('v1')
@UseGuards(AuthGuard)
export class Phase1Controller {
  constructor(@Inject(Phase1Service) private readonly phase1: Phase1Service) {}

  @Get('me/learner-profile')
  async learner(@Req() request: FastifyRequest) {
    const learner = await this.phase1.getLearner(this.subject(request));
    if (!learner) throw new NotFoundException('Learner profile not found');
    return learner;
  }

  @Patch('me/learner-profile')
  updateLearner(@Body() body: unknown, @Req() request: FastifyRequest) {
    return this.call(() =>
      this.phase1.updateLearner(
        this.subject(request),
        learnerInputSchema.parse(body),
      ),
    );
  }

  @Get('tasks')
  async tasks(@Req() request: FastifyRequest) {
    return { items: await this.phase1.listTasks(this.subject(request)) };
  }

  @Post('tasks')
  createTask(@Body() body: unknown, @Req() request: FastifyRequest) {
    return this.call(() =>
      this.phase1.createTask(
        this.subject(request),
        createTaskInputSchema.parse(body),
      ),
    );
  }

  @Patch('tasks/:taskId')
  updateTask(
    @Param('taskId') taskId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    return this.call(() =>
      this.phase1.updateTask(
        this.subject(request),
        uuidPathParameterSchema.parse(taskId),
        updateTaskInputSchema.parse(body),
      ),
    );
  }

  @Get('tasks/:taskId')
  async task(@Param('taskId') taskId: string, @Req() request: FastifyRequest) {
    const task = await this.phase1.getTask(
      this.subject(request),
      uuidPathParameterSchema.parse(taskId),
    );
    if (!task) throw new NotFoundException('Task not found');
    return task;
  }

  @Post('sessions')
  createSession(
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: FastifyRequest,
  ) {
    return this.call(async () => {
      const command = createSessionInputSchema.parse(body);
      return this.sessionResponse(
        await this.phase1.createSession(
          this.subject(request),
          command.taskId,
          idempotencyKey ? idempotencyKeySchema.parse(idempotencyKey) : null,
          command.conversationMode,
        ),
      );
    });
  }

  @Get('sessions')
  async sessions(@Req() request: FastifyRequest) {
    return {
      items: (await this.phase1.listSessions(this.subject(request))).map(
        (session) => ({
          ...session,
          startedAt: session.startedAt?.toISOString() ?? null,
          endedAt: session.endedAt?.toISOString() ?? null,
          createdAt: session.createdAt.toISOString(),
        }),
      ),
    };
  }

  @Get('sessions/:sessionId')
  session(
    @Param('sessionId') sessionId: string,
    @Req() request: FastifyRequest,
  ) {
    return this.call(async () =>
      this.sessionResponse(
        await this.phase1.getSession(
          this.subject(request),
          uuidPathParameterSchema.parse(sessionId),
        ),
      ),
    );
  }

  @Get('sessions/:sessionId/turns')
  turns(@Param('sessionId') sessionId: string, @Req() request: FastifyRequest) {
    return this.call(async () => ({
      items: await this.phase1.getTurns(
        this.subject(request),
        uuidPathParameterSchema.parse(sessionId),
      ),
    }));
  }

  @Get('sessions/:sessionId/events')
  events(
    @Param('sessionId') sessionId: string,
    @Req() request: FastifyRequest,
  ) {
    return this.call(async () => ({
      items: await this.phase1.getEvents(
        this.subject(request),
        uuidPathParameterSchema.parse(sessionId),
      ),
    }));
  }

  @Post('sessions/:sessionId/activate')
  activate(
    @Param('sessionId') sessionId: string,
    @Req() request: FastifyRequest,
  ) {
    return this.call(async () =>
      this.sessionResponse(
        await this.phase1.activateSession(
          this.subject(request),
          uuidPathParameterSchema.parse(sessionId),
        ),
      ),
    );
  }

  @Post('sessions/:sessionId/turns')
  addTurn(
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    return this.call(async () =>
      this.sessionResponse(
        await this.phase1.addTurn(
          this.subject(request),
          uuidPathParameterSchema.parse(sessionId),
          turnInputSchema.parse(body),
        ),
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
      const event = sessionEventInputSchema.parse(body);
      return this.phase1.ingestEvent(
        this.subject(request),
        uuidPathParameterSchema.parse(sessionId),
        sessionEventSchema.parse({
          id: event.clientEventId,
          type: event.type,
          turnId: event.turnId,
          payload: event.payload,
          createdAt: new Date(),
        }),
      );
    });
  }

  @Post('sessions/:sessionId/end')
  end(
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    return this.call(async () => {
      const command = endSessionInputSchema.parse(body);
      return this.sessionResponse(
        await this.phase1.endSession(
          this.subject(request),
          uuidPathParameterSchema.parse(sessionId),
          command.reason,
        ),
      );
    });
  }

  private subject(request: FastifyRequest): string {
    return request.authenticatedPrincipal!.externalSubject;
  }

  private sessionResponse(session: SessionState) {
    return {
      ...session,
      completedCriterionIds: [...session.completedCriterionIds],
    };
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
