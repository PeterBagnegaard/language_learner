import { describe, expect, it, vi } from 'vitest';
import {
  getCompletedFunctionCall,
  parseOpenAIRealtimeEvent,
  sendFunctionCallOutput,
} from './index';

describe('OpenAI Realtime integration boundary', () => {
  it('rejects malformed provider events', () => {
    expect(parseOpenAIRealtimeEvent('{')).toBeNull();
    expect(parseOpenAIRealtimeEvent(JSON.stringify({ nope: true }))).toBeNull();
  });

  it('extracts a completed function call', () => {
    const event = parseOpenAIRealtimeEvent(
      JSON.stringify({
        type: 'response.output_item.done',
        item: {
          type: 'function_call',
          call_id: 'call_1',
          name: 'record_spike_event',
          arguments: '{"proof":"tool-call"}',
        },
      }),
    );

    expect(event && getCompletedFunctionCall(event)).toEqual({
      callId: 'call_1',
      name: 'record_spike_event',
      argumentsJson: '{"proof":"tool-call"}',
    });
  });

  it('sends a function result and asks the model to continue', () => {
    const send = vi.fn();
    sendFunctionCallOutput({ readyState: 'open', send }, 'call_1', {
      accepted: true,
    });

    expect(send).toHaveBeenCalledTimes(2);
    expect(JSON.parse(send.mock.calls[0]?.[0] as string)).toMatchObject({
      type: 'conversation.item.create',
      item: { call_id: 'call_1', type: 'function_call_output' },
    });
  });
});
