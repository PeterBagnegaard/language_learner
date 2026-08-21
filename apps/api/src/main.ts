import 'reflect-metadata';
import { createApplication } from './application.js';
import { loadConfig } from './config.js';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const app = await createApplication(config);
  await app.listen(config.PORT, '0.0.0.0');
}

void bootstrap();
