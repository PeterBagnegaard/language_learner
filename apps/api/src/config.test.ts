import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('configuration', () => {
  it('defaults audio retention to 30 days', () => {
    expect(loadConfig({ NODE_ENV: 'test' }).AUDIO_RETENTION_DAYS).toBe(30);
  });

  it('rejects development auth in production', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'production', AUTH_MODE: 'development' }),
    ).toThrow(/forbidden/i);
  });

  it('requires Clerk keys in Clerk mode', () => {
    expect(() => loadConfig({ NODE_ENV: 'test', AUTH_MODE: 'clerk' })).toThrow(
      /Clerk mode requires/i,
    );
  });
});
