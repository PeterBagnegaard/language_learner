import {
  Controller,
  Body,
  Get,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AuthGuard } from '../auth/auth.guard.js';
import { uuidPathParameterSchema } from '../phase1/phase1.contracts.js';
import { EvaluationService } from './evaluation.service.js';
import {
  evaluationFeedbackInputSchema,
  evaluationHumanReviewInputSchema,
  evaluationRerunInputSchema,
  evaluationTutorInputSchema,
} from './evaluation.contracts.js';
import {
  evaluationPolicy,
  evaluationPolicyKeys,
} from '@language-learner/backend';
import { z } from 'zod';

@Controller('v1/sessions/:sessionId/evaluation')
@UseGuards(AuthGuard)
export class EvaluationController {
  constructor(
    @Inject(EvaluationService) private readonly evaluations: EvaluationService,
  ) {}

  @Get()
  latest(
    @Param('sessionId') sessionId: string,
    @Req() request: FastifyRequest,
    @Query('version') version?: string,
  ) {
    return this.evaluations.latest(
      request.authenticatedPrincipal!.externalSubject,
      uuidPathParameterSchema.parse(sessionId),
      version === undefined
        ? undefined
        : z.coerce.number().int().positive().parse(version),
    );
  }

  @Get('versions')
  versions(
    @Param('sessionId') sessionId: string,
    @Req() request: FastifyRequest,
  ) {
    return this.evaluations.versions(
      request.authenticatedPrincipal!.externalSubject,
      uuidPathParameterSchema.parse(sessionId),
    );
  }

  @Get('policies')
  policies() {
    return {
      items: evaluationPolicyKeys.map((key) => {
        const policy = evaluationPolicy(key);
        return {
          key: policy.key,
          label: policy.label,
          description: policy.description,
        };
      }),
    };
  }

  @Post('rerun')
  rerun(
    @Param('sessionId') sessionId: string,
    @Req() request: FastifyRequest,
    @Body() body: unknown,
  ) {
    return this.evaluations.rerun(
      request.authenticatedPrincipal!.externalSubject,
      uuidPathParameterSchema.parse(sessionId),
      evaluationRerunInputSchema.parse(body ?? {}),
    );
  }

  @Post('tutor')
  tutor(
    @Param('sessionId') sessionId: string,
    @Req() request: FastifyRequest,
    @Body() body: unknown,
  ) {
    return this.evaluations.tutor(
      request.authenticatedPrincipal!.externalSubject,
      uuidPathParameterSchema.parse(sessionId),
      evaluationTutorInputSchema.parse(body),
    );
  }

  @Post(':evaluationId/feedback')
  feedback(
    @Param('sessionId') sessionId: string,
    @Param('evaluationId') evaluationId: string,
    @Req() request: FastifyRequest,
    @Body() body: unknown,
  ) {
    return this.evaluations.feedback(
      request.authenticatedPrincipal!.externalSubject,
      uuidPathParameterSchema.parse(sessionId),
      uuidPathParameterSchema.parse(evaluationId),
      evaluationFeedbackInputSchema.parse(body),
    );
  }

  @Post(':evaluationId/human-review')
  humanReview(
    @Param('sessionId') sessionId: string,
    @Param('evaluationId') evaluationId: string,
    @Req() request: FastifyRequest,
    @Body() body: unknown,
  ) {
    return this.evaluations.setHumanReview(
      request.authenticatedPrincipal!.externalSubject,
      uuidPathParameterSchema.parse(sessionId),
      uuidPathParameterSchema.parse(evaluationId),
      evaluationHumanReviewInputSchema.parse(body),
    );
  }
}
