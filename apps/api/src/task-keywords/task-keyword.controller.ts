import {
  keywordAdditionSchema,
  keywordGenerationInputSchema,
} from '@language-learner/backend';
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
import { AuthGuard } from '../auth/auth.guard.js';
import { TaskKeywordService } from './task-keyword.service.js';

@Controller('v1')
@UseGuards(AuthGuard)
export class TaskKeywordController {
  constructor(
    @Inject(TaskKeywordService) private readonly keywords: TaskKeywordService,
  ) {}
  @Post('task-keywords/generate')
  draft(@Req() req: FastifyRequest, @Body() body: unknown) {
    return this.keywords.generateDraft(
      req.authenticatedPrincipal!.externalSubject,
      keywordGenerationInputSchema.parse(body),
    );
  }
  @Get('tasks/:taskId/keywords')
  list(@Req() req: FastifyRequest, @Param('taskId') taskId: string) {
    return this.keywords.list(
      req.authenticatedPrincipal!.externalSubject,
      z.string().uuid().parse(taskId),
    );
  }
  @Post('tasks/:taskId/keywords')
  add(
    @Req() req: FastifyRequest,
    @Param('taskId') taskId: string,
    @Body() body: unknown,
  ) {
    return this.keywords.add(
      req.authenticatedPrincipal!.externalSubject,
      z.string().uuid().parse(taskId),
      keywordAdditionSchema.parse(body).meaning,
    );
  }
}
