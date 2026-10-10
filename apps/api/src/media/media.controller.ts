import { DomainError } from '@language-learner/backend';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AuthGuard } from '../auth/auth.guard.js';
import { uuidPathParameterSchema } from '../phase1/phase1.contracts.js';
import {
  createMediaUploadInputSchema,
  finalizeMediaUploadInputSchema,
} from './media.contracts.js';
import { MediaService } from './media.service.js';

@Controller('v1/sessions/:sessionId/media')
@UseGuards(AuthGuard)
export class MediaController {
  constructor(@Inject(MediaService) private readonly media: MediaService) {}

  @Get()
  list(@Param('sessionId') sessionId: string, @Req() request: FastifyRequest) {
    return this.call(() =>
      this.media.list(
        request.authenticatedPrincipal!.externalSubject,
        uuidPathParameterSchema.parse(sessionId),
      ),
    );
  }

  @Post('uploads')
  createUpload(
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    return this.call(() =>
      this.media.createUpload(
        request.authenticatedPrincipal!.externalSubject,
        uuidPathParameterSchema.parse(sessionId),
        createMediaUploadInputSchema.parse(body),
      ),
    );
  }

  @Post(':mediaId/finalize')
  finalizeUpload(
    @Param('sessionId') sessionId: string,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    return this.call(() =>
      this.media.finalizeUpload(
        request.authenticatedPrincipal!.externalSubject,
        uuidPathParameterSchema.parse(sessionId),
        uuidPathParameterSchema.parse(mediaId),
        finalizeMediaUploadInputSchema.parse(body),
      ),
    );
  }

  @Get(':mediaId/playback')
  playback(
    @Query('variant') variant: unknown,
    @Param('sessionId') sessionId: string,
    @Param('mediaId') mediaId: string,
    @Req() request: FastifyRequest,
  ) {
    return this.call(() =>
      this.media.playback(
        request.authenticatedPrincipal!.externalSubject,
        uuidPathParameterSchema.parse(sessionId),
        uuidPathParameterSchema.parse(mediaId),
        z.enum(['auto', 'original']).default('auto').parse(variant),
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
        if (error.code === 'not_found' || error.code === 'not_owned') {
          throw new NotFoundException(error.message);
        }
        if (error.code === 'invalid_state' || error.code === 'conflict') {
          throw new ConflictException(error.message);
        }
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}
