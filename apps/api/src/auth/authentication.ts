import { createClerkClient } from '@clerk/backend';
import type { AppConfig } from '../config.js';

export type AuthenticatedPrincipal = {
  externalSubject: string;
};

export interface Authenticator {
  authenticate(request: Request): Promise<AuthenticatedPrincipal | null>;
}

export class DevelopmentAuthenticator implements Authenticator {
  constructor(private readonly subject: string) {}

  async authenticate(): Promise<AuthenticatedPrincipal> {
    return { externalSubject: this.subject };
  }
}

export class ClerkAuthenticator implements Authenticator {
  private readonly client;

  constructor(private readonly config: AppConfig) {
    if (!config.CLERK_PUBLISHABLE_KEY || !config.CLERK_SECRET_KEY) {
      throw new Error('Clerk credentials are not configured');
    }
    this.client = createClerkClient({
      publishableKey: config.CLERK_PUBLISHABLE_KEY,
      secretKey: config.CLERK_SECRET_KEY,
    });
  }

  async authenticate(request: Request): Promise<AuthenticatedPrincipal | null> {
    const requestState = await this.client.authenticateRequest(request, {
      acceptsToken: 'session_token',
      authorizedParties: this.config.CLERK_AUTHORIZED_PARTIES.split(',').map(
        (party) => party.trim(),
      ),
      ...(this.config.CLERK_JWT_KEY
        ? { jwtKey: this.config.CLERK_JWT_KEY }
        : {}),
    });
    const auth = requestState.toAuth();
    return auth?.userId ? { externalSubject: auth.userId } : null;
  }
}

export function createAuthenticator(config: AppConfig): Authenticator {
  return config.AUTH_MODE === 'clerk'
    ? new ClerkAuthenticator(config)
    : new DevelopmentAuthenticator(config.DEV_AUTH_SUBJECT);
}
