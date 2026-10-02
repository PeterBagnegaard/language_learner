import { describe, expect, it } from 'vitest';
import { realtimeToolCallInputSchema } from './realtime.controller.js';

describe('realtime tool boundary', () => {
  const call = {
    clientEventId: '40000000-0000-4000-8000-000000000001',
    providerCallId: 'call-1',
    arguments: {},
  };
  it.each(['record_hint', 'record_language_switch', 'save_user_vocabulary'])(
    'rejects the removed %s tool',
    (name) => {
      expect(
        realtimeToolCallInputSchema.safeParse({ ...call, name }).success,
      ).toBe(false);
    },
  );
  it.each(['mark_task_criterion_complete', 'complete_task'])(
    'accepts the remaining %s tool name',
    (name) => {
      expect(
        realtimeToolCallInputSchema.safeParse({ ...call, name }).success,
      ).toBe(true);
    },
  );
});
