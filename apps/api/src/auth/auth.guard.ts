import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type {
  AuthenticatedPrincipal,
  Authenticator,
} from './authentication.js';

export const AUTHENTICATOR = Symbol('AUTHENTICATOR');

declare module 'fastify' {
  interface FastifyRequest {
    authenticatedPrincipal?: AuthenticatedPrincipal;
  }
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(AUTHENTICATOR) private readonly authenticator: Authenticator,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const url = new URL(
      request.url,
      `${request.protocol}://${request.hostname}`,
    );
    const webRequest = new Request(url, {
      headers: request.headers as HeadersInit,
      method: request.method,
    });
    const principal = await this.authenticator.authenticate(webRequest);

    if (!principal) throw new UnauthorizedException();
    request.authenticatedPrincipal = principal;
    return true;
  }
}
