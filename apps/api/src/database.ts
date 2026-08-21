import { DatabaseConnection } from '@language-learner/database';
import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';

export const APP_DATABASE = Symbol('APP_DATABASE');

@Injectable()
export class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(
    @Inject(APP_DATABASE) private readonly connection: DatabaseConnection,
  ) {}

  onApplicationShutdown(): Promise<void> {
    return this.connection.close();
  }
}
