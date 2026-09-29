import {
  dictionaryInputSchema,
  dictionaryListQuerySchema,
  dictionaryMatchInputSchema,
  matchDictionary,
} from '@language-learner/backend';
import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AuthGuard } from '../auth/auth.guard.js';
import { DictionaryService } from './dictionary.service.js';
export const dictionaryUpdateSchema = dictionaryInputSchema.extend({
  revision: z.number().int().positive(),
});
export const dictionaryPreviewSchema = dictionaryMatchInputSchema
  .omit({ continuation: true })
  .extend({
    forms: dictionaryInputSchema.shape.forms,
  });
@Controller('v1/dictionary')
@UseGuards(AuthGuard)
export class DictionaryController {
  constructor(
    @Inject(DictionaryService) private readonly dictionary: DictionaryService,
  ) {}
  @Get() list(@Req() req: FastifyRequest, @Query() query: unknown) {
    return this.dictionary.list(
      req.authenticatedPrincipal!.externalSubject,
      dictionaryListQuerySchema.parse(query),
    );
  }
  @Post() create(@Req() req: FastifyRequest, @Body() body: unknown) {
    return this.dictionary.create(
      req.authenticatedPrincipal!.externalSubject,
      dictionaryInputSchema.parse(body),
    );
  }
  @Put(':id') update(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { revision, ...input } = dictionaryUpdateSchema.parse(body);
    return this.dictionary.update(
      req.authenticatedPrincipal!.externalSubject,
      z.string().uuid().parse(id),
      input,
      revision,
    );
  }
  @Delete(':id') remove(@Req() req: FastifyRequest, @Param('id') id: string) {
    return this.dictionary.remove(
      req.authenticatedPrincipal!.externalSubject,
      z.string().uuid().parse(id),
    );
  }
  @Post('matches') match(@Req() req: FastifyRequest, @Body() body: unknown) {
    return this.dictionary.match(
      req.authenticatedPrincipal!.externalSubject,
      dictionaryMatchInputSchema.parse(body),
    );
  }
  @Post('preview') preview(@Body() body: unknown) {
    const input = dictionaryPreviewSchema.parse(body);
    const { nextPosition: _position, ...result } = matchDictionary(
      input.text,
      input.language,
      [
        {
          id: 'preview',
          parentId: null,
          name: '',
          language: input.language,
          forms: input.forms,
        },
      ],
    );
    return result;
  }
}
