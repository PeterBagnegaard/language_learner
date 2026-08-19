export type OpenAIRealtimeEvent = {
  type: string;
  [key: string]: unknown;
};

export type OpenAIFunctionCall = {
  callId: string;
  name: string;
  argumentsJson: string;
};

export type RealtimeDataChannel = {
  readyState: string;
  send(data: string): void;
};

export function parseOpenAIRealtimeEvent(
  data: unknown,
): OpenAIRealtimeEvent | null {
  if (typeof data !== 'string') return null;

  try {
    const parsed: unknown = JSON.parse(data);
    if (!isRecord(parsed) || typeof parsed.type !== 'string') return null;
    return parsed as OpenAIRealtimeEvent;
  } catch {
    return null;
  }
}

export function getCompletedFunctionCall(
  event: OpenAIRealtimeEvent,
): OpenAIFunctionCall | null {
  if (event.type !== 'response.output_item.done' || !isRecord(event.item)) {
    return null;
  }

  const item = event.item;
  if (
    item.type !== 'function_call' ||
    typeof item.call_id !== 'string' ||
    typeof item.name !== 'string' ||
    typeof item.arguments !== 'string'
  ) {
    return null;
  }

  return {
    callId: item.call_id,
    name: item.name,
    argumentsJson: item.arguments,
  };
}

export function sendFunctionCallOutput(
  channel: RealtimeDataChannel,
  callId: string,
  output: unknown,
): void {
  if (channel.readyState !== 'open') {
    throw new Error('Realtime data channel is not open');
  }

  channel.send(
    JSON.stringify({
      type: 'conversation.item.create',
      item: {
        type: 'function_call_output',
        call_id: callId,
        output: JSON.stringify(output),
      },
    }),
  );
  channel.send(JSON.stringify({ type: 'response.create' }));
}

export function describeRealtimeEvent(
  event: OpenAIRealtimeEvent,
): string | null {
  switch (event.type) {
    case 'session.created':
      return 'OpenAI session created';
    case 'session.updated':
      return 'OpenAI session configured';
    case 'input_audio_buffer.speech_started':
      return 'Learner speech started';
    case 'input_audio_buffer.speech_stopped':
      return 'Learner speech stopped';
    case 'response.created':
      return 'Tutor response started';
    case 'response.done':
      return 'Tutor response completed';
    case 'error':
      return 'OpenAI realtime error';
    default:
      return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
