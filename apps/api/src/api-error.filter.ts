import {
  ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { DomainError, type DomainErrorCode } from '@language-learner/backend';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

const codeByStatus: Readonly<Record<number, string>> = {
  400: 'invalid_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  422: 'unprocessable_entity',
  429: 'rate_limited',
  503: 'service_unavailable',
};

const statusByDomainCode: Readonly<Record<DomainErrorCode, number>> = {
  conflict: HttpStatus.CONFLICT,
  invalid_command: HttpStatus.BAD_REQUEST,
  invalid_state: HttpStatus.CONFLICT,
  not_found: HttpStatus.NOT_FOUND,
  not_owned: HttpStatus.FORBIDDEN,
};

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<FastifyRequest>();
    const reply = context.getResponse<FastifyReply>();
    const status = this.statusFor(exception);
    const response =
      exception instanceof HttpException
        ? exception.getResponse()
        : exception instanceof DomainError
          ? exception.message
          : exception instanceof z.ZodError
            ? { message: exception.issues }
            : null;
    const { message, details } = this.describe(status, response);
    const requestId = String(request.id);

    if (status >= 500) {
      const exceptionMessage =
        exception instanceof Error ? exception.message : String(exception);
      this.logger.error(
        `${request.method} ${request.url} failed (${requestId}): ${exceptionMessage}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    reply
      .header('x-request-id', requestId)
      .status(status)
      .send({
        error: {
          code: codeByStatus[status] ?? 'internal_error',
          message,
          ...(details === undefined ? {} : { details }),
          requestId,
        },
      });
  }

  private statusFor(exception: unknown): number {
    if (exception instanceof HttpException) return exception.getStatus();
    if (exception instanceof DomainError) {
      return statusByDomainCode[exception.code];
    }
    if (exception instanceof z.ZodError) return HttpStatus.BAD_REQUEST;
    return HttpStatus.INTERNAL_SERVER_ERROR;
  }

  private describe(
    status: number,
    response: string | object | null,
  ): { message: string; details?: unknown } {
    if (status >= 500) return { message: 'Internal server error' };
    if (typeof response === 'string') return { message: response };
    if (response && 'message' in response) {
      const value = response.message;
      if (typeof value === 'string') return { message: value };
      return { message: 'Request validation failed', details: value };
    }
    if (status === HttpStatus.BAD_REQUEST && response) {
      return { message: 'Request validation failed', details: response };
    }
    return { message: 'Request failed' };
  }
}
