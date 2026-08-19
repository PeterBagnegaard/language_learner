import { describe, expect, it } from 'vitest';
import { SpikeSessionService } from './spike-session.service.js';

describe('SpikeSessionService', () => {
  it('owns, deduplicates, and cleanly ends spike events', () => {
    const service = new SpikeSessionService();
    const session = service.create('user_1');

    expect(
      service.recordEvent(session.id, 'user_1', {
        id: 'event_1',
        proof: 'function call worked',
      }),
    ).toBe('recorded');
    expect(
      service.recordEvent(session.id, 'user_1', {
        id: 'event_1',
        proof: 'function call worked',
      }),
    ).toBe('duplicate');
    expect(service.end(session.id, 'user_1')).toMatchObject({
      status: 'ended',
    });
    expect(
      service.recordEvent(session.id, 'user_1', {
        id: 'event_2',
        proof: 'too late',
      }),
    ).toBe('ended');
    expect(service.end(session.id, 'other_user')).toBeNull();
  });
});
