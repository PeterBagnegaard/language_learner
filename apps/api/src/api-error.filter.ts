import {
  ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

const codeByStatus: Readonly<Record<number, string>> = {
  400: 'invalid_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  422: 'unprocessable_entity',
  429: 'rate_limited',
};

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<FastifyRequest>();
    const reply = context.getResponse<FastifyReply>();
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const response =
      exception instanceof HttpException ? exception.getResponse() : null;
    const { message, details } = this.describe(status, response);
    const requestId = String(request.id);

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
